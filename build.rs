fn main() {
    println!("cargo:rerun-if-changed=icon.ico");
    winresource::WindowsResource::new()
        .set_icon("icon.ico")
        .set("FileDescription", "Zapret2-GUI")
        .compile()
        .unwrap();
    if std::env::var_os("CARGO_FEATURE_ADMIN").is_some() {
        embed_manifest::embed_manifest(
            embed_manifest::new_manifest("Zapret.UI").requested_execution_level(
                embed_manifest::manifest::ExecutionLevel::RequireAdministrator,
            ),
        )
        .unwrap();
    }
}
