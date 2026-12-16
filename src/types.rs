use std::sync::{Mutex, MutexGuard};

use libffi::middle::{Cif, Type};
use napi::bindgen_prelude::*;
use napi_derive::napi;

#[derive(Clone, Copy, PartialEq, Eq)]
#[napi(string_enum = "lowercase")]
pub enum FfiKind {
  Void,
  Int8,
  Uint8,
  Int16,
  Uint16,
  Int32,
  Uint32,
  Int64,
  Uint64,
  Float32,
  Float64,
  Pointer,
}

pub(crate) fn failure(message: impl Into<String>) -> Error {
  Error::new(Status::GenericFailure, message.into())
}

pub(crate) fn to_u64(value: &BigInt) -> Result<u64> {
  let (signed, raw, lossless) = value.get_u64();
  if signed || !lossless {
    return Err(Error::new(
      Status::InvalidArg,
      "Value must be a non-negative uint64",
    ));
  }
  Ok(raw)
}

pub(crate) fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
  mutex
    .lock()
    .unwrap_or_else(|poisoned| poisoned.into_inner())
}

fn kind_type(kind: FfiKind) -> Type {
  match kind {
    FfiKind::Void => Type::void(),
    FfiKind::Int8 => Type::i8(),
    FfiKind::Uint8 => Type::u8(),
    FfiKind::Int16 => Type::i16(),
    FfiKind::Uint16 => Type::u16(),
    FfiKind::Int32 => Type::i32(),
    FfiKind::Uint32 => Type::u32(),
    FfiKind::Int64 => Type::i64(),
    FfiKind::Uint64 => Type::u64(),
    FfiKind::Float32 => Type::f32(),
    FfiKind::Float64 => Type::f64(),
    FfiKind::Pointer => Type::pointer(),
  }
}

pub(crate) fn build_cif(arg_kinds: &[FfiKind], return_kind: FfiKind) -> Result<Cif> {
  let args = arg_kinds
    .iter()
    .map(|kind| kind_type(*kind))
    .collect::<Vec<_>>();
  Cif::try_new(args, kind_type(return_kind)).map_err(|_| failure("ffi_prep_cif failed"))
}
