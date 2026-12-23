//! The side menu: expand and collapse, scroll buttons and tooltips.
use crate::{dom::*, preferences::{self, reduced_motion, say}};
use wasm_bindgen::JsCast;
use web_sys::{HtmlButtonElement, HtmlElement, KeyboardEvent, StorageEvent};

const KEY: &str = "taithai.navigation.expanded.v1";

fn expanded() -> bool {
    attr(&root(), "data-navigation-expanded") == "true"
}

#[derive(Clone)]
struct Menu {
    nav: HtmlElement,
    scroller: HtmlElement,
    previous: HtmlButtonElement,
    next: HtmlButtonElement,
    tooltip: HtmlElement,
}

pub fn start() {
    let Some(nav) = all("[data-site-navigation]").into_iter().next() else { return };
    let find = |selector: &str| within(&nav, selector).into_iter().next().expect("complete menu");
    let toggle = find("[data-nav-toggle]");
    let tooltip: HtmlElement = make("div", "");
    tooltip.set_class_name("site-nav-tooltip");
    set_attr(&tooltip, "role", "tooltip");
    set_attr(&tooltip, "aria-hidden", "true");
    tooltip.set_hidden(true);
    let _ = body().append_child(&tooltip);
    let menu = Menu {
        scroller: find("[data-nav-scroller]"),
        previous: find("[data-nav-previous]").unchecked_into(),
        next: find("[data-nav-next]").unchecked_into(),
        nav,
        tooltip,
    };

    on(&toggle, "click", {
        let (menu, toggle) = (menu.clone(), toggle.clone());
        move |_| {
            let next = !expanded();
            set_attr(&root(), "data-navigation-expanded", &next.to_string());
            save(KEY, if next { "1" } else { "0" });
            menu.tooltip.set_hidden(true);
            menu.label(&toggle);
            menu.update();
        }
    });
    on(&window(), "storage", {
        let (menu, toggle) = (menu.clone(), toggle.clone());
        move |event| {
            let event: &StorageEvent = event.unchecked_ref();
            if event.key().as_deref() == Some(KEY) {
                set_attr(&root(), "data-navigation-expanded", &(event.new_value().as_deref() == Some("1")).to_string());
                menu.label(&toggle);
                menu.update();
            }
        }
    });
    for (button, direction) in [(&menu.previous, -1.0), (&menu.next, 1.0)] {
        let owner = menu.clone();
        on(button, "click", move |_| owner.scroll(direction));
    }
    for name in ["scroll", "resize"] {
        let owner = menu.clone();
        let target: web_sys::EventTarget = if name == "scroll" { menu.scroller.clone().into() } else { window().into() };
        on(&target, name, move |_| {
            owner.tooltip.set_hidden(true);
            owner.update();
        });
    }
    for link in within(&menu.scroller, "a[data-navigation-item]") {
        for name in ["pointerenter", "focus"] {
            let (owner, link_) = (menu.clone(), link.clone());
            on(&link, name, move |_| owner.show_tooltip(&link_));
        }
        for name in ["pointerleave", "blur", "click"] {
            let tooltip = menu.tooltip.clone();
            on(&link, name, move |_| tooltip.set_hidden(true));
        }
    }
    let tooltip = menu.tooltip.clone();
    on(&document(), "keydown", move |event| {
        if event.unchecked_ref::<KeyboardEvent>().key() == "Escape" {
            tooltip.set_hidden(true);
        }
    });
    preferences::watch(move || {
        menu.label(&toggle);
        menu.update();
    });
}

impl Menu {
    fn label(&self, toggle: &HtmlElement) {
        let words = if expanded() { say("ย่อเมนู", "Collapse menu") } else { say("ขยายเมนู", "Expand menu") };
        set_attr(toggle, "aria-label", words);
        set_attr(toggle, "aria-expanded", &expanded().to_string());
        for label in within(toggle, ".site-nav-toggle-label") {
            label.set_text_content(Some(words));
        }
        set_attr(&self.scroller, "aria-label", say("เมนูหลัก", "Main navigation"));
        set_attr(&self.previous, "aria-label", say("เลื่อนเมนูก่อนหน้า", "Previous navigation items"));
        set_attr(&self.next, "aria-label", say("เลื่อนเมนูถัดไป", "Next navigation items"));
    }

    fn computed(&self, element: &HtmlElement, name: &str) -> String {
        let style = window().get_computed_style(element).ok().flatten();
        style.and_then(|style| style.get_property_value(name).ok()).unwrap_or_default()
    }
    fn horizontal(&self) -> bool {
        self.computed(&self.scroller, "flex-direction").starts_with("row")
    }

    fn scroll(&self, direction: f64) {
        let across = self.horizontal();
        let size = if across { self.scroller.client_width() } else { self.scroller.client_height() };
        let behavior = if reduced_motion() { "auto" } else { "smooth" };
        style(&self.scroller, "scroll-behavior", behavior);
        let distance = direction * f64::max(48.0, f64::from(size) * 0.75);
        self.scroller.scroll_by_with_x_and_y(if across { distance } else { 0.0 }, if across { 0.0 } else { distance });
    }

    fn update(&self) {
        let height = window().inner_height().ok().and_then(|value| value.as_f64()).unwrap_or(768.0);
        let rect = self.nav.get_bounding_client_rect();
        let pixels = |name| self.computed(&self.nav, name).trim_end_matches("px").parse::<f64>().unwrap_or(0.0);
        let available = f64::max(144.0, (height - rect.top().max(pixels("top")) - 16.0).floor());
        style(&self.nav, "--site-nav-available-height", &format!("{available}px"));

        let across = self.horizontal();
        set_attr(&self.nav, "data-nav-axis", if across { "horizontal" } else { "vertical" });
        // Keep the page's last lines clear of the menu bar on phones.
        if across && self.computed(&self.nav, "position") == "fixed" {
            let space = (rect.height() + pixels("bottom").max(0.0) + 16.0).ceil();
            style(&root(), "--site-nav-bottom-space", &format!("{space}px"));
        } else {
            let _ = root().style().remove_property("--site-nav-bottom-space");
        }

        let s = &self.scroller;
        let (extent, position) = if across {
            (s.scroll_width() - s.client_width(), s.scroll_left())
        } else {
            (s.scroll_height() - s.client_height(), s.scroll_top())
        };
        set_attr(&self.nav, "data-nav-overflow", &(extent > 2).to_string());
        self.previous.set_hidden(extent <= 2 || f64::from(position) <= 2.0);
        self.next.set_hidden(extent <= 2 || f64::from(position) >= f64::from(extent) - 2.0);
    }

    fn show_tooltip(&self, link: &HtmlElement) {
        if expanded() {
            return;
        }
        let tip = &self.tooltip;
        tip.set_text_content(Some(within(link, ".site-nav-label").first().map(|label| text(label)).unwrap_or_default().trim()));
        tip.set_hidden(false);
        let (target, size) = (link.get_bounding_client_rect(), tip.get_bounding_client_rect());
        let (left, top, side) = if self.horizontal() {
            (target.left() + (target.width() - size.width()) / 2.0, target.top() - size.height() - 10.0, "top")
        } else {
            (target.right() + 10.0, target.top() + (target.height() - size.height()) / 2.0, "right")
        };
        let width = f64::from(root().client_width());
        set_attr(tip, "data-placement", side);
        style(tip, "left", &format!("{}px", left.min(width - size.width() - 8.0).max(8.0)));
        style(tip, "top", &format!("{}px", top.max(8.0)));
    }
}
