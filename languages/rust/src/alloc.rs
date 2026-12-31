//! The C physics needs `malloc` and `free`, which this target does not have, so lend it Rust's allocator.
//! Each block starts with its own size, because `free` is not told it.

use std::alloc::{Layout, alloc, dealloc};

const HEADER: usize = 16;

fn layout(total: usize) -> Option<Layout> {
    Layout::from_size_align(total, HEADER).ok()
}

/// # Safety
/// Called only by C, under the usual rules for `malloc`.
#[unsafe(no_mangle)]
unsafe extern "C" fn malloc(size: usize) -> *mut u8 {
    let Some(total) = size.checked_add(HEADER) else { return std::ptr::null_mut() };
    let Some(layout) = layout(total) else { return std::ptr::null_mut() };
    unsafe {
        let block = alloc(layout);
        if block.is_null() {
            return block;
        }
        block.cast::<usize>().write(total);
        block.add(HEADER)
    }
}

/// # Safety
/// `p` must be null or come from `malloc` above.
#[unsafe(no_mangle)]
unsafe extern "C" fn free(p: *mut u8) {
    if p.is_null() {
        return;
    }
    unsafe {
        let block = p.sub(HEADER);
        if let Some(layout) = layout(block.cast::<usize>().read()) {
            dealloc(block, layout);
        }
    }
}
