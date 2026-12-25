use std::collections::HashMap;
use std::error::Error as StdError;
use std::os::raw::c_void;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{LazyLock, Mutex};

use libloading::Error as LoadError;
use libloading::Library;
#[cfg(unix)]
use libloading::os::unix::Library as UnixLibrary;
use napi::bindgen_prelude::*;
use napi_derive::napi;

use crate::types::{failure, lock, to_u64};

type LibraryEntry = (Option<String>, Library);

static LIBRARIES: LazyLock<Mutex<HashMap<u64, LibraryEntry>>> =
  LazyLock::new(|| Mutex::new(HashMap::new()));
static NEXT_LIBRARY: AtomicU64 = AtomicU64::new(1);

fn describe_library_error(action: &str, error: &LoadError) -> String {
  match StdError::source(error) {
    Some(source) => format!("{action} failed: {source}"),
    None => error.to_string(),
  }
}

#[cfg(unix)]
fn open_current_process_library() -> Result<(Option<String>, Library)> {
  Ok((None, UnixLibrary::this().into()))
}

#[cfg(windows)]
fn open_current_process_library() -> Result<(Option<String>, Library)> {
  Err(Error::new(
    Status::InvalidArg,
    "Library path must be a string; null is not supported on Windows".to_owned(),
  ))
}

#[napi]
pub fn open_library(path: Option<String>) -> Result<u64> {
  let entry = match path {
    Some(path) => {
      let library = unsafe { Library::new(path.as_str()) }
        .map_err(|error| failure(describe_library_error("dlopen", &error)))?;
      (Some(path), library)
    }
    None => open_current_process_library()?,
  };
  let handle = NEXT_LIBRARY.fetch_add(1, Ordering::Relaxed);
  lock(&LIBRARIES).insert(handle, entry);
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
  let (_, library) = guard
    .get(&handle)
    .ok_or_else(|| failure("Library is closed"))?;
  let symbol = unsafe { library.get::<*const c_void>(name.as_str()) }
    .map_err(|error| failure(describe_library_error("dlsym", &error)))?;
  Ok(*symbol as usize as u64)
}
