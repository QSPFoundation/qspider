//! E2E builds only (`tauri build --debug`): the frontend reports startup markers through
//! `e2e_mark`, which prints them on stdout so a smoke runner can check a launch without WebDriver.
//! The module is compiled only with `debug_assertions`, so release builds do not contain it.
//!
//! `e2e_clear_webview_data` (Windows) clears the webview's browsing data, so the desktop E2E runner
//! can start the next scenario on the same WebView2 profile instead of deleting it: WebView2 holds a
//! brand-new profile's first request 0.3 s to 16 s on CI, an existing one's never
//! (`apps/player-e2e/targets/desktop/fresh-app.ts`).

use std::io::Write;
use tauri::command;

/// How long the runner's clear may take before it falls back to deleting the profile.
#[cfg_attr(not(windows), allow(dead_code))]
const CLEAR_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(10);

const PREFIX: &str = "QSPIDER_E2E_MARK";

/// One stdout line: `QSPIDER_E2E_MARK <marker>[ <detail>]`, with line breaks in the detail
/// turned into spaces so the marker stays on a single line.
fn mark_line(marker: &str, detail: &str) -> String {
  let detail = detail.lines().collect::<Vec<_>>().join(" ");
  if detail.is_empty() {
    format!("{PREFIX} {marker}")
  } else {
    format!("{PREFIX} {marker} {detail}")
  }
}

#[command]
pub fn e2e_mark(marker: String, detail: String) {
  let mut out = std::io::stdout().lock();
  let _ = writeln!(out, "{}", mark_line(&marker, &detail));
  let _ = out.flush();
}

/// How long a clear's steps took: reaching `about:blank`, then WebView2's clear.
#[cfg_attr(not(windows), allow(dead_code))]
struct ClearTimes {
  blank_ms: u128,
  clear_ms: u128,
}

/// Where a clear failed: the step (`navigate`, `blank-timeout`, `start`, `clear`, `clear-timeout`), the time
/// reaching `about:blank` took when it got there, and what went wrong (for `blank-timeout`, the URL it was at).
#[cfg_attr(not(windows), allow(dead_code))]
struct ClearFailure {
  stage: &'static str,
  blank_ms: Option<u128>,
  detail: String,
}

/// The URL the webview shows once `e2e_clear_webview_data` is done, which the runner reads over WebDriver
/// (`webview-data.ts` clearReport): `about:blank#cleared;blank=<ms>;clear=<ms>`, or
/// `about:blank#failed;stage=<step>;blank=<ms or ->;detail=<percent-encoded text>`.
#[cfg_attr(not(windows), allow(dead_code))]
fn clear_outcome_url(outcome: &Result<ClearTimes, ClearFailure>) -> String {
  match outcome {
    Ok(times) => format!(
      "about:blank#cleared;blank={};clear={}",
      times.blank_ms, times.clear_ms
    ),
    Err(failure) => format!(
      "about:blank#failed;stage={};blank={};detail={}",
      failure.stage,
      failure
        .blank_ms
        .map_or_else(|| "-".to_string(), |ms| ms.to_string()),
      urlencoding::encode(&failure.detail)
    ),
  }
}

/// Starts clearing all of the webview's browsing data (IndexedDB, local and session storage, caches,
/// cookies, service workers…) and returns. First the webview goes to `about:blank`, so no app code is
/// left to write anything after the clear; then WebView2's `ClearBrowsingDataAll` runs and is awaited
/// (Tauri's `clear_all_browsing_data` returns before it is done: wry ignores its completion); then the
/// webview goes to `about:blank#cleared` (or `#failed`), with each step's time or the step that failed
/// (clear_outcome_url), which the runner waits for over WebDriver.
#[cfg(windows)]
#[command]
pub fn e2e_clear_webview_data(webview: tauri::Webview) {
  std::thread::spawn(move || {
    // Lets this command's answer reach the page before the page goes away.
    std::thread::sleep(std::time::Duration::from_millis(100));
    let outcome = clear_on_blank(&webview);
    if let Err(failure) = &outcome {
      eprintln!(
        "e2e_clear_webview_data: {} ({})",
        failure.stage, failure.detail
      );
    }
    if let Ok(url) = clear_outcome_url(&outcome).parse() {
      let _ = webview.navigate(url);
    }
  });
}

#[cfg(windows)]
fn clear_on_blank(webview: &tauri::Webview) -> Result<ClearTimes, ClearFailure> {
  use webview2_com::ClearBrowsingDataCompletedHandler;
  use webview2_com::Microsoft::Web::WebView2::Win32::{ICoreWebView2Profile2, ICoreWebView2_13};
  use windows::core::Interface;

  let fail = |stage: &'static str, blank_ms: Option<u128>, detail: String| ClearFailure {
    stage,
    blank_ms,
    detail,
  };
  let started = std::time::Instant::now();
  let blank: tauri::Url = "about:blank"
    .parse()
    .map_err(|e| fail("navigate", None, format!("{e}")))?;
  webview
    .navigate(blank)
    .map_err(|e| fail("navigate", None, e.to_string()))?;
  let deadline = started + CLEAR_TIMEOUT;
  loop {
    let url = webview.url();
    if matches!(&url, Ok(url) if url.as_str() == "about:blank") {
      break;
    }
    if std::time::Instant::now() > deadline {
      // Where the webview stayed: the app's page (the navigation never committed) or an error.
      let at = url.map_or_else(|e| format!("url error: {e}"), |url| url.to_string());
      return Err(fail("blank-timeout", None, at));
    }
    std::thread::sleep(std::time::Duration::from_millis(50));
  }
  let blank_ms = started.elapsed().as_millis();
  let clear_started = std::time::Instant::now();

  let (tx, rx) = std::sync::mpsc::channel::<Result<(), String>>();
  webview
    .with_webview(move |platform| {
      let done = tx.clone();
      // SAFETY: WebView2 COM calls on the webview's own thread, where `with_webview` runs this.
      let started = unsafe {
        platform
          .controller()
          .CoreWebView2()
          .and_then(|core| core.cast::<ICoreWebView2_13>())
          .and_then(|core| core.Profile())
          .and_then(|profile| profile.cast::<ICoreWebView2Profile2>())
          .and_then(|profile| {
            profile.ClearBrowsingDataAll(&ClearBrowsingDataCompletedHandler::create(Box::new(
              move |result| {
                let _ = done.send(result.map_err(|e| e.to_string()));
                Ok(())
              },
            )))
          })
      };
      if let Err(e) = started {
        let _ = tx.send(Err(format!("start: {e}")));
      }
    })
    .map_err(|e| fail("start", Some(blank_ms), e.to_string()))?;
  match rx.recv_timeout(CLEAR_TIMEOUT) {
    Ok(Ok(())) => Ok(ClearTimes {
      blank_ms,
      clear_ms: clear_started.elapsed().as_millis(),
    }),
    Ok(Err(e)) if e.starts_with("start: ") => Err(fail(
      "start",
      Some(blank_ms),
      e["start: ".len()..].to_string(),
    )),
    Ok(Err(e)) => Err(fail("clear", Some(blank_ms), e)),
    Err(_) => Err(fail(
      "clear-timeout",
      Some(blank_ms),
      format!("no completion within {CLEAR_TIMEOUT:?}"),
    )),
  }
}

/// Only Windows needs it (`fresh-app.ts` keeps the WebView2 profile there alone); elsewhere it fails.
#[cfg(not(windows))]
#[command]
pub fn e2e_clear_webview_data() -> Result<(), String> {
  Err("e2e_clear_webview_data is Windows only".to_string())
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn the_outcome_url_carries_each_step_time_when_cleared() {
    let times = ClearTimes {
      blank_ms: 120,
      clear_ms: 340,
    };
    assert_eq!(
      clear_outcome_url(&Ok(times)),
      "about:blank#cleared;blank=120;clear=340"
    );
  }

  #[test]
  fn the_outcome_url_names_the_failed_step_with_an_encoded_detail() {
    let failure = ClearFailure {
      stage: "blank-timeout",
      blank_ms: None,
      detail: "http://tauri.localhost/a b;c".to_string(),
    };
    assert_eq!(
      clear_outcome_url(&Err(failure)),
      "about:blank#failed;stage=blank-timeout;blank=-;detail=http%3A%2F%2Ftauri.localhost%2Fa%20b%3Bc"
    );
    let failure = ClearFailure {
      stage: "clear-timeout",
      blank_ms: Some(80),
      detail: String::new(),
    };
    assert_eq!(
      clear_outcome_url(&Err(failure)),
      "about:blank#failed;stage=clear-timeout;blank=80;detail="
    );
  }

  #[test]
  fn marker_without_detail_has_no_trailing_space() {
    assert_eq!(
      mark_line("startup-finished", ""),
      "QSPIDER_E2E_MARK startup-finished"
    );
  }

  #[test]
  fn marker_with_detail() {
    assert_eq!(
      mark_line("game-running", "g1"),
      "QSPIDER_E2E_MARK game-running g1"
    );
  }

  #[test]
  fn detail_is_kept_on_one_line() {
    assert_eq!(
      mark_line("main-text", "a\nb\r\nc"),
      "QSPIDER_E2E_MARK main-text a b c"
    );
  }
}
