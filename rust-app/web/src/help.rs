use crate::{discovery, dom::*};
use std::{cell::Cell, rc::Rc};
use web_sys::HtmlInputElement;

pub fn start() {
    let ready = Rc::new(Cell::new(false));
    let search: HtmlInputElement = by_id("helpSearch");
    on(&search, "input", {
        let ready = ready.clone();
        move |_| filter(ready.get())
    });
    discovery::start(move |loaded| {
        ready.set(loaded);
        filter(loaded);
    });
}

fn filter(ready: bool) {
    let term = by_id::<HtmlInputElement>("helpSearch").value().trim().to_lowercase();
    let mut found = false;
    for card in all("[data-help-card]") {
        let listed = !card.has_attribute("data-app-discovery") || attr(&card, "data-listed") == "true";
        let show = ready && listed && text(&card).to_lowercase().contains(&term);
        card.set_hidden(!show);
        found |= show;
    }
    by_id::<web_sys::HtmlElement>("helpNoResults").set_hidden(!ready || found);
}
