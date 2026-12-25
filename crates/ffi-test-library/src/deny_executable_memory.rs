#[cfg(not(target_arch = "arm"))]
#[repr(C)]
struct SockFilter {
  code: u16,
  jt: u8,
  jf: u8,
  k: u32,
}

#[cfg(not(target_arch = "arm"))]
#[repr(C)]
struct SockFprog {
  len: u16,
  filter: *const SockFilter,
}

#[cfg(not(target_arch = "arm"))]
fn last_errno() -> i32 {
  std::io::Error::last_os_error().raw_os_error().unwrap_or(0)
}

#[cfg(not(target_arch = "arm"))]
#[unsafe(no_mangle)]
pub extern "C" fn deny_executable_memory(_unused: Option<unsafe extern "C" fn()>) -> i32 {
  const BPF_LD_W_ABS: u16 = (libc::BPF_LD | libc::BPF_W | libc::BPF_ABS) as u16;
  const BPF_JMP_JEQ_K: u16 = (libc::BPF_JMP | libc::BPF_JEQ | libc::BPF_K) as u16;
  const BPF_JMP_JSET_K: u16 = (libc::BPF_JMP | libc::BPF_JSET | libc::BPF_K) as u16;
  const BPF_RET_K: u16 = (libc::BPF_RET | libc::BPF_K) as u16;

  let filter = [
    SockFilter {
      code: BPF_LD_W_ABS,
      jt: 0,
      jf: 0,
      k: 0,
    },
    SockFilter {
      code: BPF_JMP_JEQ_K,
      jt: 2,
      jf: 0,
      k: libc::SYS_mprotect as u32,
    },
    SockFilter {
      code: BPF_JMP_JEQ_K,
      jt: 1,
      jf: 0,
      k: libc::SYS_mmap as u32,
    },
    SockFilter {
      code: BPF_RET_K,
      jt: 0,
      jf: 0,
      k: libc::SECCOMP_RET_ALLOW,
    },
    SockFilter {
      code: BPF_LD_W_ABS,
      jt: 0,
      jf: 0,
      k: 32,
    },
    SockFilter {
      code: BPF_JMP_JSET_K,
      jt: 0,
      jf: 1,
      k: libc::PROT_EXEC as u32,
    },
    SockFilter {
      code: BPF_RET_K,
      jt: 0,
      jf: 0,
      k: libc::SECCOMP_RET_ERRNO | libc::EACCES as u32,
    },
    SockFilter {
      code: BPF_RET_K,
      jt: 0,
      jf: 0,
      k: libc::SECCOMP_RET_ALLOW,
    },
  ];
  let program = SockFprog {
    len: filter.len() as u16,
    filter: filter.as_ptr(),
  };

  let result = unsafe { libc::prctl(libc::PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0) };
  if result != 0 {
    return last_errno();
  }

  let result = unsafe {
    libc::prctl(
      libc::PR_SET_SECCOMP,
      libc::SECCOMP_MODE_FILTER as libc::c_int,
      &program as *const SockFprog,
    )
  };
  if result != 0 {
    return last_errno();
  }

  0
}

#[cfg(target_arch = "arm")]
#[unsafe(no_mangle)]
pub extern "C" fn deny_executable_memory(_unused: Option<unsafe extern "C" fn()>) -> i32 {
  libc::ENOSYS
}
