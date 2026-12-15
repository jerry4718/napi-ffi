use std::collections::HashMap;
use std::os::raw::c_void;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{LazyLock, Mutex};

use libffi::middle::{Arg, CodePtr, Ret};
use libloading::Library;
use napi::bindgen_prelude::*;
use napi_derive::napi;

use crate::types::{build_cif, failure, lock, to_u64, FfiKind};

static LIBRARIES: LazyLock<Mutex<HashMap<u64, Library>>> =
  LazyLock::new(|| Mutex::new(HashMap::new()));
static NEXT_LIBRARY: AtomicU64 = AtomicU64::new(1);

fn describe_library_error(action: &str, error: &libloading::Error) -> String {
  match std::error::Error::source(error) {
    Some(source) => format!("{action} failed: {source}"),
    None => error.to_string(),
  }
}

#[napi]
pub fn open_library(path: Option<String>) -> Result<u64> {
  let library = match path {
    Some(path) => unsafe { Library::new(path.as_str()) }
      .map_err(|error| failure(describe_library_error("dlopen", &error)))?,
    None => {
      #[cfg(unix)]
      {
        let native = libloading::os::unix::Library::this();
        Library::from(native)
      }
      #[cfg(windows)]
      {
        return Err(failure(
          "dlopen failed: null path is not supported on Windows",
        ));
      }
    }
  };
  let handle = NEXT_LIBRARY.fetch_add(1, Ordering::Relaxed);
  lock(&LIBRARIES).insert(handle, library);
  Ok(handle)
}

#[napi]
pub fn close_library(handle: BigInt) -> Result<()> {
  let handle = to_u64(&handle)?;
  let removed = lock(&LIBRARIES).remove(&handle);
  drop(removed);
  Ok(())
}

#[napi]
pub fn resolve_symbol(handle: BigInt, name: String) -> Result<u64> {
  let handle = to_u64(&handle)?;
  let guard = lock(&LIBRARIES);
  let library = guard
    .get(&handle)
    .ok_or_else(|| failure("Library is closed"))?;
  let symbol = unsafe { library.get::<*const c_void>(name.as_str()) }
    .map_err(|error| failure(describe_library_error("dlsym", &error)))?;
  Ok(*symbol as usize as u64)
}

#[napi]
pub fn call(
  pointer: BigInt,
  return_type: FfiKind,
  arg_types: Vec<FfiKind>,
  args: Vec<Buffer>,
) -> Result<Buffer> {
  let address = to_u64(&pointer)?;
  if address == 0 {
    return Err(failure("Invalid function pointer"));
  }
  if args.len() != arg_types.len() {
    return Err(Error::new(
      Status::InvalidArg,
      "Invalid argument count",
    ));
  }
  let cif = build_cif(&arg_types, return_type)?;

  let ffi_args = args
    .iter()
    .map(|slot| unsafe { Arg::new(&*(slot.as_ptr() as *const u8)) })
    .collect::<Vec<_>>();

  let mut storage: [u64; 2] = [0; 2];
  let result = if return_type == FfiKind::Void {
    Ret::void()
  } else {
    Ret::new(&mut storage)
  };
  unsafe {
    cif.call_return_into(CodePtr(address as *mut c_void), &ffi_args, result);
  }

  let output = if return_type == FfiKind::Void {
    Vec::new()
  } else {
    storage[0].to_ne_bytes().to_vec()
  };
  Ok(output.into())
}
