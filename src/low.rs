//! Low-level adapter: libffi's low layer and napi-rs raw entry points are confined to this module.

use std::os::raw::c_void;
use std::sync::Arc;
use std::{ptr, slice};

use libffi::low as libffi_low;
use libffi::middle::{Cif, Closure};
use napi::bindgen_prelude::*;

pub(crate) trait ClosureUserdata: 'static {
  fn argument_count(&self) -> usize;
  fn env_address(&self) -> usize;
  fn return_size(&self) -> usize;
  fn ensure_thread(&self);
  unsafe fn dispatch(&self, env: &Env, args: &[*const c_void], result: *mut c_void);
}

unsafe extern "C" fn callback_trampoline<U: ClosureUserdata>(
  _cif: &libffi_low::ffi_cif,
  result: &mut u8,
  args: *const *const c_void,
  userdata: &Arc<U>,
) {
  // A callback invoked from another thread must not enter Node-API/V8.
  userdata.ensure_thread();
  let result_ptr = result as *mut u8 as *mut c_void;
  let return_size = userdata.return_size();
  if return_size > 0 {
    unsafe { ptr::write_bytes(result_ptr.cast::<u8>(), 0, return_size) };
  }
  let count = userdata.argument_count();
  let arg_ptrs: &[*const c_void] = if count == 0 || args.is_null() {
    &[]
  } else {
    unsafe { slice::from_raw_parts(args, count) }
  };
  let raw_env = userdata.env_address() as sys::napi_env;
  let mut scope: sys::napi_handle_scope = ptr::null_mut();
  // Callbacks may be entered directly from libuv without a JS stack, so the
  // trampoline must provide the handle scope that Node-API requires.
  let status = unsafe { sys::napi_open_handle_scope(raw_env, &mut scope) };
  if status == sys::Status::napi_ok {
    let env = Env::from_raw(raw_env);
    unsafe { userdata.dispatch(&env, arg_ptrs, result_ptr) };
    unsafe { sys::napi_close_handle_scope(raw_env, scope) };
  }
}

pub(crate) fn create_closure<U: ClosureUserdata>(
  cif: Cif,
  userdata: &'static Arc<U>,
) -> std::result::Result<Closure<'static>, String> {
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
  check_status(
    unsafe { sys::napi_get_global(raw_env, &mut raw_this) },
    "Get global object failed",
  )?;
  let mut raw_result = ptr::null_mut();
  check_status(
    unsafe {
      sys::napi_make_callback(
        raw_env,
        ptr::null_mut(),
        raw_this,
        raw_function,
        raw_args.len(),
        raw_args.as_ptr(),
        &mut raw_result,
      )
    },
    "Call Function failed",
  )?;
  unsafe { Ret::from_napi_value(raw_env, raw_result) }
}

pub(crate) struct PointerObject {
  pub(crate) address: usize,
  pub(crate) is_array_buffer: bool,
  pub(crate) detached: bool,
}

fn check_status(status: sys::napi_status, message: &str) -> Result<()> {
  if status == sys::Status::napi_ok {
    Ok(())
  } else {
    Err(Error::new(Status::from(status), message.to_owned()))
  }
}

fn arraybuffer_is_detached(raw_env: sys::napi_env, raw_value: sys::napi_value) -> bool {
  let mut property = ptr::null_mut();
  let key = b"detached\0";
  let status =
    unsafe { sys::napi_get_named_property(raw_env, raw_value, key.as_ptr().cast(), &mut property) };
  if status != sys::Status::napi_ok {
    return false;
  }
  let mut detached = false;
  let status = unsafe { sys::napi_get_value_bool(raw_env, property, &mut detached) };
  status == sys::Status::napi_ok && detached
}

pub(crate) fn inspect_pointer_object(env: &Env, value: Unknown) -> Result<Option<PointerObject>> {
  let raw_env = env.raw();
  let raw_value = value.raw();

  if value.is_typedarray()? {
    let mut kind: sys::napi_typedarray_type = unsafe { std::mem::zeroed() };
    let mut length = 0usize;
    let mut data = ptr::null_mut();
    let mut buffer = ptr::null_mut();
    let mut byte_offset = 0usize;
    check_status(
      unsafe {
        sys::napi_get_typedarray_info(
          raw_env,
          raw_value,
          &mut kind,
          &mut length,
          &mut data,
          &mut buffer,
          &mut byte_offset,
        )
      },
      "Failed to read TypedArray data",
    )?;
    let detached = arraybuffer_is_detached(raw_env, buffer);
    return Ok(Some(PointerObject {
      address: data as usize,
      is_array_buffer: false,
      detached,
    }));
  }

  if value.is_dataview()? {
    let mut length = 0usize;
    let mut data = ptr::null_mut();
    let mut buffer = ptr::null_mut();
    let mut byte_offset = 0usize;
    check_status(
      unsafe {
        sys::napi_get_dataview_info(
          raw_env,
          raw_value,
          &mut length,
          &mut data,
          &mut buffer,
          &mut byte_offset,
        )
      },
      "Failed to read DataView data",
    )?;
    let detached = arraybuffer_is_detached(raw_env, buffer);
    return Ok(Some(PointerObject {
      address: data as usize,
      is_array_buffer: false,
      detached,
    }));
  }

  if value.is_buffer()? {
    let mut data = ptr::null_mut();
    let mut length = 0usize;
    check_status(
      unsafe { sys::napi_get_buffer_info(raw_env, raw_value, &mut data, &mut length) },
      "Failed to read Buffer data",
    )?;
    return Ok(Some(PointerObject {
      address: data as usize,
      is_array_buffer: false,
      detached: false,
    }));
  }

  if value.is_arraybuffer()? {
    let mut data = ptr::null_mut();
    let mut length = 0usize;
    check_status(
      unsafe { sys::napi_get_arraybuffer_info(raw_env, raw_value, &mut data, &mut length) },
      "Failed to read ArrayBuffer data",
    )?;
    let detached = arraybuffer_is_detached(raw_env, raw_value);
    return Ok(Some(PointerObject {
      address: data as usize,
      is_array_buffer: true,
      detached,
    }));
  }

  Ok(None)
}

pub(crate) fn to_unknown(env: &Env, value: impl ToNapiValue) -> Result<Unknown<'static>> {
  let raw_env = env.raw();
  let raw = unsafe { ToNapiValue::to_napi_value(raw_env, value) }?;
  Ok(unsafe { Unknown::from_raw_unchecked(raw_env, raw) })
}

pub(crate) fn event_loop_address(env: &Env) -> Result<u64> {
  let raw = env.get_uv_event_loop()?;
  Ok(raw as usize as u64)
}
