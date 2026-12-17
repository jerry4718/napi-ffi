//! Low-level adapter: libffi's low layer and napi-rs raw entry points are confined to this module.

use std::os::raw::c_void;
use std::result::Result as StdResult;
use std::sync::Arc;
use std::{ptr, slice};

use libffi::low as libffi_low;
use libffi::middle::{Cif, Closure};
use napi::bindgen_prelude::*;

pub(crate) trait ClosureUserdata: 'static {
  fn argument_count(&self) -> usize;
  fn env_address(&self) -> usize;
  unsafe fn dispatch(&self, env: &Env, args: &[*const c_void], result: &mut [u8; 8]);
}

unsafe extern "C" fn callback_trampoline<U: ClosureUserdata>(
  _cif: &libffi_low::ffi_cif,
  result: &mut u64,
  args: *const *const c_void,
  userdata: &Arc<U>,
) {
  let count = userdata.argument_count();
  let arg_ptrs: &[*const c_void] = if count == 0 || args.is_null() {
    &[]
  } else {
    unsafe { slice::from_raw_parts(args, count) }
  };
  let mut result_bytes = [0u8; 8];
  let raw_env = userdata.env_address() as sys::napi_env;
  let mut scope: sys::napi_handle_scope = ptr::null_mut();
  // Callbacks may be entered directly from libuv without a JS stack, so the
  // trampoline must provide the handle scope that Node-API requires.
  if unsafe { sys::napi_open_handle_scope(raw_env, &mut scope) } == sys::Status::napi_ok {
    let env = Env::from_raw(raw_env);
    unsafe {
      userdata.dispatch(&env, arg_ptrs, &mut result_bytes);
    }
    unsafe { sys::napi_close_handle_scope(raw_env, scope) };
  }
  unsafe {
    ptr::copy_nonoverlapping(
      result_bytes.as_ptr(),
      result as *mut u64 as *mut u8,
      size_of::<u64>(),
    );
  }
}

pub(crate) fn create_closure<U: ClosureUserdata>(
  cif: Cif,
  userdata: &'static Arc<U>,
) -> StdResult<Closure<'static>, String> {
  Closure::try_new(cif, callback_trampoline::<U>, userdata)
    .map_err(|_| "ffi_closure_alloc failed".to_string())
}

pub(crate) fn call_callback<Args, Ret>(
  env: &Env,
  function: Function<'_, Args, Ret>,
  args: Args,
) -> Result<Ret>
where
  Args: JsValuesTupleIntoVec,
  Ret: FromNapiValue,
{
  let raw_env = env.raw();
  let raw_function = unsafe { ToNapiValue::to_napi_value(raw_env, function) }?;
  let raw_args = args.into_vec(raw_env)?;
  let mut raw_this = ptr::null_mut();
  // napi_make_callback requires an object receiver, while napi_call_function
  // accepted undefined. The global object is the least surprising receiver.
  let status = unsafe { sys::napi_get_global(raw_env, &mut raw_this) };
  if status != sys::Status::napi_ok {
    return Err(Error::new(Status::from(status), "Get global object failed"));
  }
  let mut raw_result = ptr::null_mut();
  let status = unsafe {
    sys::napi_make_callback(
      raw_env,
      ptr::null_mut(),
      raw_this,
      raw_function,
      raw_args.len(),
      raw_args.as_ptr(),
      &mut raw_result,
    )
  };
  if status != sys::Status::napi_ok {
    return Err(Error::new(Status::from(status), "Call Function failed"));
  }
  unsafe { Ret::from_napi_value(raw_env, raw_result) }
}

pub(crate) fn event_loop_address(env: &Env) -> Result<u64> {
  let raw = env.get_uv_event_loop()?;
  Ok(raw as usize as u64)
}
