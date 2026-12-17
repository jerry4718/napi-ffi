use std::collections::HashMap;
use std::os::raw::c_void;
use std::process;
use std::ptr;
use std::sync::{Arc, LazyLock, Mutex};
use std::thread::{self, ThreadId};

use libffi::middle::Closure;
use napi::bindgen_prelude::*;
use napi_derive::napi;

use crate::low::{self, ClosureUserdata};
use crate::types::{build_cif, failure, lock, to_u64, FfiKind};

type CallbackFunction = FunctionRef<FnArgs<(Vec<Buffer>,)>, CallbackResult>;

#[napi(object)]
pub struct CallbackResult {
  pub status: u32,
  pub data: Option<Buffer>,
}

struct CallbackState {
  env: usize,
  function: Mutex<Option<CallbackFunction>>,
  arg_kinds: Vec<FfiKind>,
  return_kind: FfiKind,
  thread_id: ThreadId,
}

impl ClosureUserdata for CallbackState {
  fn argument_count(&self) -> usize {
    self.arg_kinds.len()
  }

  fn env_address(&self) -> usize {
    self.env
  }

  unsafe fn dispatch(&self, env: &Env, args: &[*const c_void], result: &mut [u8; 8]) {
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
  result: &mut [u8; 8],
) {
  if state.thread_id != thread::current().id() {
    eprintln!("Callbacks can only be invoked on the system thread they were created on");
    process::abort();
  }

  let mut slots = Vec::with_capacity(state.arg_kinds.len());
  for (index, kind) in state.arg_kinds.iter().enumerate() {
    let argument = args[index];
    let bytes = unsafe { read_callback_argument(*kind, argument) };
    slots.push(bytes.to_vec().into());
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

  let payload = match low::call_callback(env, function, (slots,).into()) {
    Ok(payload) => payload,
    // Calls can be interrupted when their environment is being torn down,
    // such as when a Worker is stopped from inside a callback.
    Err(_) => return,
  };

  match payload.status {
    0 => {
      if let Some(data) = payload.data {
        match encode_callback_return(state.return_kind, &data) {
          Some(bytes) => {
            let length = bytes.len().min(result.len());
            result[..length].copy_from_slice(&bytes[..length]);
          }
          None => {
            eprintln!("Callback returned invalid value for declared FFI type");
            process::abort();
          }
        }
      } else if state.return_kind != FfiKind::Void {
        eprintln!("Callback returned invalid value for declared FFI type");
        process::abort();
      }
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
    // 4 means the JavaScript callback was garbage collected: silently return a zero value.
    _ => {}
  }
}

unsafe fn read_callback_argument(kind: FfiKind, pointer: *const c_void) -> [u8; 8] {
  let mut out = [0u8; 8];
  match kind {
    FfiKind::Void => {}
    FfiKind::Int8 => {
      let value = unsafe { ptr::read_unaligned(pointer as *const i8) };
      out[0] = value as u8;
    }
    FfiKind::Uint8 => {
      let value = unsafe { ptr::read_unaligned(pointer as *const u8) };
      out[0] = value;
    }
    FfiKind::Int16 => {
      let value = unsafe { ptr::read_unaligned(pointer as *const i16) };
      out[..2].copy_from_slice(&value.to_ne_bytes());
    }
    FfiKind::Uint16 => {
      let value = unsafe { ptr::read_unaligned(pointer as *const u16) };
      out[..2].copy_from_slice(&value.to_ne_bytes());
    }
    FfiKind::Int32 => {
      let value = unsafe { ptr::read_unaligned(pointer as *const i32) };
      out[..4].copy_from_slice(&value.to_ne_bytes());
    }
    FfiKind::Uint32 => {
      let value = unsafe { ptr::read_unaligned(pointer as *const u32) };
      out[..4].copy_from_slice(&value.to_ne_bytes());
    }
    FfiKind::Int64 => {
      let value = unsafe { ptr::read_unaligned(pointer as *const i64) };
      out.copy_from_slice(&value.to_ne_bytes());
    }
    FfiKind::Uint64 => {
      let value = unsafe { ptr::read_unaligned(pointer as *const u64) };
      out.copy_from_slice(&value.to_ne_bytes());
    }
    FfiKind::Float32 => {
      let value = unsafe { ptr::read_unaligned(pointer as *const f32) };
      out[..4].copy_from_slice(&value.to_ne_bytes());
    }
    FfiKind::Float64 => {
      let value = unsafe { ptr::read_unaligned(pointer as *const f64) };
      out.copy_from_slice(&value.to_ne_bytes());
    }
    FfiKind::Pointer => {
      let value = unsafe { ptr::read_unaligned(pointer as *const *const c_void) } as usize;
      let bytes = value.to_ne_bytes();
      out[..bytes.len()].copy_from_slice(&bytes);
    }
  }
  out
}

// Expand the 8-byte slot returned by JavaScript into the return bytes required by the libffi callback ABI.
fn encode_callback_return(kind: FfiKind, data: &[u8]) -> Option<Vec<u8>> {
  match kind {
    FfiKind::Void => Some(Vec::new()),
    FfiKind::Int8 => {
      let value = *data.first()? as i8;
      Some((value as i64 as u64).to_ne_bytes().to_vec())
    }
    FfiKind::Uint8 => {
      let value = *data.first()?;
      Some((value as u64).to_ne_bytes().to_vec())
    }
    FfiKind::Int16 => {
      let value = i16::from_ne_bytes([*data.first()?, *data.get(1)?]);
      Some((value as i64 as u64).to_ne_bytes().to_vec())
    }
    FfiKind::Uint16 => {
      let value = u16::from_ne_bytes([*data.first()?, *data.get(1)?]);
      Some((value as u64).to_ne_bytes().to_vec())
    }
    FfiKind::Int32 => {
      let bytes: [u8; 4] = data.get(..4)?.try_into().ok()?;
      let value = i32::from_ne_bytes(bytes);
      Some((value as i64 as u64).to_ne_bytes().to_vec())
    }
    FfiKind::Uint32 => {
      let bytes: [u8; 4] = data.get(..4)?.try_into().ok()?;
      let value = u32::from_ne_bytes(bytes);
      Some((value as u64).to_ne_bytes().to_vec())
    }
    FfiKind::Int64 => {
      let bytes: [u8; 8] = data.get(..8)?.try_into().ok()?;
      Some(i64::from_ne_bytes(bytes).to_ne_bytes().to_vec())
    }
    FfiKind::Uint64 => {
      let bytes: [u8; 8] = data.get(..8)?.try_into().ok()?;
      Some(u64::from_ne_bytes(bytes).to_ne_bytes().to_vec())
    }
    FfiKind::Float32 => {
      let bytes: [u8; 4] = data.get(..4)?.try_into().ok()?;
      Some(f32::from_ne_bytes(bytes).to_ne_bytes().to_vec())
    }
    FfiKind::Float64 => {
      let bytes: [u8; 8] = data.get(..8)?.try_into().ok()?;
      Some(f64::from_ne_bytes(bytes).to_ne_bytes().to_vec())
    }
    FfiKind::Pointer => {
      let bytes: [u8; 8] = data.get(..8)?.try_into().ok()?;
      let address = u64::from_ne_bytes(bytes) as usize;
      Some(address.to_ne_bytes().to_vec())
    }
  }
}

#[napi]
pub fn register_callback(
  env: Env,
  arg_types: Vec<FfiKind>,
  return_type: FfiKind,
  callback: Function<FnArgs<(Vec<Buffer>,)>, CallbackResult>,
) -> Result<u64> {
  if arg_types.contains(&FfiKind::Void) {
    return Err(Error::new(
      Status::InvalidArg,
      "Argument type must not be 'void'",
    ));
  }
  let function_ref = callback.create_ref()?;
  let cif = build_cif(&arg_types, return_type)?;
  let userdata = Box::into_raw(Box::new(Arc::new(CallbackState {
    env: env.raw() as usize,
    function: Mutex::new(Some(function_ref)),
    arg_kinds: arg_types,
    return_kind: return_type,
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
