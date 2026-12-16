//! Low-level adapter: libffi's low layer and napi-rs raw entry points are confined to this module.

use std::os::raw::c_void;
use std::sync::Arc;
use std::{ptr, slice};

use libffi::low as libffi_low;
use libffi::middle::{Cif, Closure};
use napi::{Env, Result as NapiResult};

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
  let env = Env::from_raw(userdata.env_address() as _);
  let mut result_bytes = [0u8; 8];
  unsafe {
    userdata.dispatch(&env, arg_ptrs, &mut result_bytes);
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
) -> Result<Closure<'static>, String> {
  Closure::try_new(cif, callback_trampoline::<U>, userdata)
    .map_err(|_| "ffi_closure_alloc failed".to_string())
}

pub(crate) fn event_loop_address(env: &Env) -> NapiResult<u64> {
  let raw = env.get_uv_event_loop()?;
  Ok(raw as usize as u64)
}
