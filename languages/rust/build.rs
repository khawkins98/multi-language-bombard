use std::env;

fn main() {
    // tools/build.sh compiles the shared physics and says where it is.
    let lib = env::var("BOMBARD_LIB").expect("run tools/build.sh, which sets BOMBARD_LIB");
    println!("cargo:rustc-link-search=native={lib}");
    println!("cargo:rustc-link-lib=static=bombard_phys");
    println!("cargo:rustc-link-lib=static=box3d");
    println!("cargo:rerun-if-env-changed=BOMBARD_LIB");
    println!("cargo:rerun-if-changed={lib}");
}
