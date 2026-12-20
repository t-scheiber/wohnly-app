# GLib iterator backport

This is the crates.io glib 0.18.5 archive, SHA-256
`233daaf6e83ae6a12a52055f568f9d7cf4671dabb78ff9560ab6da230ce00ee5`.
GTK 3 requires the 0.18 series. The only source change is the two-line
[upstream fix](https://github.com/gtk-rs/gtk-rs-core/pull/1343) for
[RUSTSEC-2024-0429](https://rustsec.org/advisories/RUSTSEC-2024-0429.html)
in src/variant_iter.rs. GLib writes the returned string pointer through a
mutable reference.

With GLib development headers installed, run
`cargo test --release --lib variant_iter::tests` here. In the parent Tauri
project, run `cargo tree --locked --target x86_64-unknown-linux-gnu -i glib`
to confirm Cargo selects this directory. Remove the patch and this directory
when the upstream GTK stack no longer requires affected GLib versions.
