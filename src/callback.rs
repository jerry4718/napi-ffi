use std::collections::HashMap;
use std::os::raw::c_void;
use std::process;
use std::sync::{Arc, LazyLock, Mutex};
use std::thread::{self, ThreadId};

use libffi::middle::Closure;
use napi::bindgen_prelude::*;
use napi_derive::napi;

use crate::low::{self, ClosureUserdata};
use crate::types::{ConvertContext, FfiKind, TypedSignature, failure, lock, to_u64};

type CallbackFunction = FunctionRef<FnArgs<(Vec<Unknown<'static>>,)>, Vec<Unknown<'static>>>;

struct CallbackState {
  env: usize,
  function: Mutex<Option<CallbackFunction>>,
  signature: TypedSignature,
  thread_id: ThreadId,
}

impl ClosureUserdata for CallbackState {
  fn argument_count(&self) -> usize {
    self.signature.arguments.len()
  }

  fn env_address(&self) -> usize {
    self.env
  }

  fn return_size(&self) -> usize {
    self.signature.return_type.size()
  }

  fn ensure_thread(&self) {
    if self.thread_id != thread::current().id() {
      eprintln!("Callbacks can only be invoked on the system thread they were created on");
      process::abort();
    }
  }

  unsafe fn dispatch(&self, env: &Env, args: &[*const c_void], result: *mut c_void) {
    dispatch_callback(self, env, args, result);
  }
}

struct CallbackEntry {
  closure: Closure<'static>,
  userdata: *mut Arc<CallbackState>,
}

// libffi closures are invoked only on the thread that created them; the global map provides synchronization.
unsafe impl Send for CallbackEntry {}

static CALLBACKS: LazyLock<Mutex<HashMap<u64, CallbackEntry>>> =
  LazyLock::new(|| Mutex::new(HashMap::new()));

fn dispatch_callback(
  state: &CallbackState,
  env: &Env,
  args: &[*const c_void],
  result: *mut c_void,
) {
  let mut values: Vec<Unknown<'static>> = Vec::with_capacity(state.signature.arguments.len());
  for (index, kind) in state.signature.arguments.iter().enumerate() {
    let Ok(value) = (unsafe { kind.read_js(env, args[index]) }) else {
      return;
    };
    values.push(value);
  }

  let function = {
    let guard = lock(&state.function);
    guard
      .as_ref()
      .and_then(|function| function.borrow_back(env).ok())
  };
  let Some(function) = function else {
    return;
  };

  let payload = match low::call_callback(env, function, FnArgs::from((values,))) {
    Ok(payload) => payload,
    // Calls can be interrupted when their environment is being torn down,
    // such as when a Worker is stopped from inside a callback.
    Err(_) => return,
  };

  let status = payload
    .first()
    .and_then(|item| unsafe { item.cast::<u32>() }.ok())
    .unwrap_or(3);
  match status {
    0 => {
      let Some(raw) = payload.get(1) else {
        eprintln!("Callback returned invalid value for declared FFI type");
        process::abort();
      };
      let mut context = ConvertContext::CallbackReturn;
      let Ok(()) = (unsafe {
        state
          .signature
          .return_type
          .write_js(env, raw, &mut context, result)
      }) else {
        eprintln!("Callback returned invalid value for declared FFI type");
        process::abort();
      };
    }
    1 => {
      eprintln!("Callbacks cannot throw an exception");
      process::abort();
    }
    2 => {
      eprintln!("Callbacks cannot return promises");
      process::abort();
    }
    3 => {
      eprintln!("Callback returned invalid value for declared FFI type");
      process::abort();
    }
    // 4 means the JavaScript callback was garbage collected. The return storage
    // was already zeroed for the exact declared return width by the trampoline.
    _ => {}
  }
}

#[napi]
pub fn register_callback(
  env: Env,
  arg_types: Vec<FfiKind>,
  return_type: FfiKind,
  callback: Function<FnArgs<(Vec<Unknown<'static>>,)>, Vec<Unknown<'static>>>,
) -> Result<u64> {
  let signature = TypedSignature::new(arg_types, return_type);
  if signature.arguments.iter().any(|kind| kind.is_void()) {
    return Err(Error::new(
      Status::InvalidArg,
      "Argument type must not be 'void'",
    ));
  }
  let function_ref = callback.create_ref()?;
  let cif = signature.build_cif()?;
  let userdata = Box::into_raw(Box::new(Arc::new(CallbackState {
    env: env.raw() as usize,
    function: Mutex::new(Some(function_ref)),
    signature,
    thread_id: thread::current().id(),
  })));
  let userdata_ref: &'static Arc<CallbackState> = unsafe { &*userdata };

  let closure = match low::create_closure(cif, userdata_ref) {
    Ok(closure) => closure,
    Err(message) => {
      unsafe {
        drop(Box::from_raw(userdata));
      }
      return Err(failure(message));
    }
  };
  let address = (*closure.code_ptr()) as usize as u64;

  lock(&CALLBACKS).insert(address, CallbackEntry { closure, userdata });
  Ok(address)
}

#[napi]
pub fn unregister_callback(pointer: BigInt) -> Result<()> {
  let address = to_u64(&pointer)?;
  let entry = lock(&CALLBACKS).remove(&address);
  if let Some(CallbackEntry { closure, userdata }) = entry {
    drop(closure);
    unsafe {
      drop(Box::from_raw(userdata));
    }
  }
  Ok(())
}
