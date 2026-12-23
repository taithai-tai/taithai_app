//! Builds the static `/rust` folder: `cargo run --release -p taithai-site`.
use std::{env, error::Error, fs, path::Path, process::Command};
use taithai_core::routes::{PAGES, rust_href};
use wasm_bindgen_cli_support::Bindgen;

/// Applies the saved theme before first paint. WebAssembly loads too late to prevent a flash.
const BOOT: &str = r#"<script>(function(d,p){try{p=(JSON.parse(localStorage.getItem('taithai.preferences.v1'))||{}).preferences||{};d.dataset.navigationExpanded=String(localStorage.getItem('taithai.navigation.expanded.v1')==='1')}catch(e){p={}}var t=p.theme==='dark'||p.theme==='light'?p.theme:matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';d.dataset.theme=t;d.style.colorScheme=t;d.dataset.accent=p.accent||'terracotta';d.dataset.fontSize=p.fontSize||'default'})(document.documentElement)</script>"#;
// The original stays the indexed copy while both editions exist.
const HEAD: &str = r#"<meta name="robots" content="noindex"><script src="/release-info.js"></script><script type="module">import start from '/rust/pkg/app.js';start({module_or_path:'/rust/pkg/app_bg.wasm'})</script></head>"#;

/// The original site's permission checks reveal administrator links, so there is one implementation of them.
const ACCESS: &str = r#"<script type="module" src="/assets/site-owner-ui.js"></script><script type="module" src="/assets/site-access-ui.js"></script></head>"#;

fn main() -> Result<(), Box<dyn Error>> {
    let source = Path::new(env!("CARGO_MANIFEST_DIR")).parent().ok_or("no workspace")?;
    let output = source.parent().ok_or("no repository")?.join("rust");

    let built = Command::new(env!("CARGO"))
        .args(["build", "--release", "-p", "taithai-web", "--target", "wasm32-unknown-unknown", "--target-dir"])
        .arg(source.join("target"))
        .current_dir(source)
        .status()?;
    if !built.success() {
        return Err("the browser code did not compile".into());
    }

    if output.exists() {
        fs::remove_dir_all(&output)?;
    }
    fs::create_dir_all(output.join("assets"))?;
    for file in fs::read_dir(source.join("static"))? {
        let file = file?;
        fs::copy(file.path(), output.join("assets").join(file.file_name()))?;
    }
    for page in PAGES {
        let html = fs::read_to_string(source.join("pages").join(page.source).with_extension("tmpl"))?;
        let folder = output.join(page.path.trim_start_matches("/rust/"));
        fs::create_dir_all(&folder)?;
        fs::write(folder.join("index.html"), render(&html, page.source)?)?;
    }
    Bindgen::new()
        .input_path(source.join("target/wasm32-unknown-unknown/release/taithai_web.wasm"))
        .out_name("app")
        .web(true)?
        .typescript(false)
        .generate(output.join("pkg"))?;
    println!("Built {} pages in {}", PAGES.len(), output.display());
    Ok(())
}

fn render(html: &str, name: &str) -> Result<String, String> {
    if html.contains("<script") {
        return Err(format!("{name}: page sources must not contain scripts"));
    }
    let html = relink(html);
    let charset = html.find("<meta charset").ok_or(format!("{name}: no charset"))?;
    let after = charset + html[charset..].find('>').ok_or(format!("{name}: broken charset"))? + 1;
    let html = format!("{}{BOOT}{}", &html[..after], &html[after..]);
    let html = html.replacen("</head>", HEAD, 1);
    let html = if html.contains("href=\"/admin/") { html.replacen("</head>", ACCESS, 1) } else { html };
    Ok(html.replacen("<body ", &format!("<body data-rust-page=\"{name}\" "), 1))
}

fn relink(html: &str) -> String {
    let mut parts = html.split("href=\"");
    let mut out = parts.next().unwrap_or_default().to_owned();
    for part in parts {
        out.push_str("href=\"");
        match part.split_once('"') {
            Some((href, rest)) => {
                out.push_str(&rust_href(href));
                out.push('"');
                out.push_str(rest);
            }
            None => out.push_str(part),
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pages_are_linked_and_wired() {
        let html = r#"<html><head><meta charset="utf-8"></head><body class="x"><a href="/S/">a</a><a href="/ACE/">b</a></body></html>"#;
        let page = render(html, "home").unwrap();
        assert!(page.contains(r#"href="/rust/S/""#) && page.contains(r#"href="/ACE/""#));
        assert!(page.contains("/rust/pkg/app.js") && page.contains(r#"data-rust-page="home""#));
        assert!(!page.contains("site-access-ui"));
        assert!(render(&html.replace("/ACE/", "/admin/"), "home").unwrap().contains("site-access-ui"));
        assert!(render("<script></script>", "x").is_err());
    }
}
