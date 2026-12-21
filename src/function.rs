use std::ffi::CString;
use std::mem::size_of;
use std::os::raw::c_void;

use libffi::middle::{Arg, Cif, CodePtr, Ret};
use napi::bindgen_prelude::*;
use napi_derive::napi;

use crate::types::{
  failure, to_u64, ArgumentLayout, ConversionError, ConvertContext, FfiKind, TypedKind,
  TypedSignature,
};

struct AlignedStorage {
  words: Vec<u64>,
}

impl AlignedStorage {
  fn new(byte_len: usize) -> Self {
    Self {
      words: vec![0; byte_len.div_ceil(size_of::<u64>())],
    }
  }

  fn as_ptr(&self) -> *const u8 {
    self.words.as_ptr().cast::<u8>()
  }

  fn as_mut_ptr(&mut self) -> *mut u8 {
    self.words.as_mut_ptr().cast::<u8>()
  }
}

#[napi]
pub struct NativeFunction {
  pointer: u64,
  cif: Cif,
  signature: TypedSignature,
  layout: ArgumentLayout,
}

// SAFETY: `Cif` contains raw pointers only because libffi does not expose its
// synchronized type. The CIF is immutable after construction and `call` only
// reads it during the synchronous `ffi_call` on the owning JavaScript thread.
unsafe impl Send for NativeFunction {}
unsafe impl Sync for NativeFunction {}

impl NativeFunction {
  fn invoke<T>(
    &self,
    env: &Env,
    args: &[Unknown],
    read_result: impl FnOnce(&TypedKind, *const c_void) -> Result<T>,
  ) -> Result<T> {
    if args.len() != self.signature.arguments.len() {
      return Err(Error::new(
        Status::InvalidArg,
        format!(
          "Invalid argument count: expected {}, got {}",
          self.signature.arguments.len(),
          args.len()
        ),
      ));
    }

    let mut strings: Vec<CString> = Vec::new();
    let mut storage = AlignedStorage::new(self.layout.byte_len);
    for (index, kind) in self.signature.arguments.iter().enumerate() {
      let mut context = ConvertContext::Argument {
        index,
        strings: &mut strings,
      };
      let pointer = unsafe { storage.as_mut_ptr().add(self.layout.slots[index]) }.cast::<c_void>();
      unsafe { kind.write_js(env, &args[index], &mut context, pointer) }
        .map_err(ConversionError::into_napi)?;
    }

    let ffi_args: Vec<Arg> = self
      .layout
      .slots
      .iter()
      .map(|offset| Arg::new(unsafe { &*storage.as_ptr().add(*offset) }))
      .collect();
    let return_kind = self.signature.return_type;
    let mut return_storage = AlignedStorage::new(return_kind.size());
    let ret = if return_kind.is_void() {
      Ret::void()
    } else {
      Ret::new(unsafe { &mut *return_storage.as_mut_ptr() })
    };
    unsafe {
      self
        .cif
        .call_return_into(CodePtr(self.pointer as *mut c_void), &ffi_args, ret);
    }
    read_result(&return_kind, return_storage.as_ptr().cast::<c_void>())
  }
}

#[napi]
impl NativeFunction {
  #[napi(constructor)]
  pub fn new(pointer: BigInt, arg_types: Vec<FfiKind>, return_type: FfiKind) -> Result<Self> {
    let address = to_u64(&pointer)?;
    if address == 0 {
      return Err(failure("Invalid function pointer"));
    }
    let signature = TypedSignature::new(arg_types, return_type);
    let cif = signature.build_cif()?;
    let layout = signature.argument_layout();
    Ok(Self {
      pointer: address,
      cif,
      signature,
      layout,
    })
  }

  #[napi]
  pub fn call_number(&self, env: Env, args: Vec<Unknown>) -> Result<f64> {
    self.invoke(&env, &args, |kind, pointer| {
      unsafe { kind.read_number(pointer) }.ok_or_else(|| failure("Return value is not a number"))
    })
  }

  #[napi]
  pub fn call_bigint(&self, env: Env, args: Vec<Unknown>) -> Result<BigInt> {
    self.invoke(&env, &args, |kind, pointer| {
      unsafe { kind.read_bigint(pointer) }.ok_or_else(|| failure("Return value is not a bigint"))
    })
  }

  #[napi]
  pub fn call_void(&self, env: Env, args: Vec<Unknown>) -> Result<()> {
    self.invoke(&env, &args, |kind, _pointer| {
      if kind.is_void() {
        Ok(())
      } else {
        Err(failure("Return value is not void"))
      }
    })
  }
}
