// Stetch Figma Studio — macOS 자체 네이티브 창 (WKWebView)
// macOS 내장 osascript -l JavaScript (JXA) 로 실행된다. Xcode CLT·외부 패키지 불필요.
//
// 사용: osascript -l JavaScript window.js "http://127.0.0.1:3056/" "/path/StetchFigmaStudio.icns" "/path/server.pid"
//   argv[0] = 앱 URL, argv[1] = 아이콘 경로(선택), argv[2] = 이 창이 띄운 서버 PID 파일(선택)
//
// 설계 원칙
//  * 런처(StetchFigmaStudio)가 exec 로 이 스크립트에 프로세스를 넘기므로, 이 프로세스가 곧 앱이다.
//  * 창을 띄우지 못하면 브라우저로 대신 열고 조용히 끝낸다(런처로 돌아갈 수 없기 때문).
//  * 단계(stage)마다 로그를 남겨, 실패 시 app.log 에서 어느 호출에서 깨졌는지 바로 알 수 있게 한다.
//  * 부가 기능(파일 선택 창·외부 링크 처리·메뉴)은 실패해도 창 자체는 반드시 뜨게 분리한다.

// 주의: 최상위에서 ObjC.import 를 실패시키면 로그 한 줄 없이 죽는다.
//       import 는 run() 안에서 단계별로 try/catch 와 함께 수행한다.

var STETCH_WINDOW_TITLE = 'Stetch Figma Studio';
var STETCH_DEFAULT_URL = 'http://127.0.0.1:3056/';
var STETCH_INITIAL_WIDTH = 1040;
var STETCH_INITIAL_HEIGHT = 780;
var STETCH_MIN_WIDTH = 420;
var STETCH_MIN_HEIGHT = 600;

// 델리게이트·창·웹뷰가 실행 중 수거되지 않도록 붙잡아 둔다.
var STETCH_KEEP = {};
// 지금 어느 단계인지 — 오류 로그에 함께 남긴다.
var STETCH_STAGE = 'init';

function stetchLog(message) {
  try {
    console.log('[window.js][' + STETCH_STAGE + '] ' + message);
  } catch (e) {
    // 로그를 못 남겨도 창은 떠야 한다.
  }
}

function stetchStage(name, note) {
  STETCH_STAGE = name;
  stetchLog('단계 ' + name + (note ? ' — ' + note : ''));
}

function stetchDescribeError(err) {
  var parts = [];
  try {
    if (err === null || err === undefined) return 'unknown';
    if (typeof err === 'string') return err;
  } catch (e0) {
    return 'unknown';
  }
  try { if (err.name) parts.push('name=' + err.name); } catch (e1) {}
  try { if (err.message) parts.push('message=' + err.message); } catch (e2) {}
  try { if (err.line !== undefined && err.line !== null) parts.push('line=' + err.line); } catch (e3) {}
  try { if (err.column !== undefined && err.column !== null) parts.push('column=' + err.column); } catch (e4) {}
  try { if (err.stack) parts.push('stack=' + String(err.stack).replace(/\s*\n\s*/g, ' | ')); } catch (e5) {}
  if (!parts.length) {
    try { parts.push(String(err)); } catch (e6) { parts.push('unknown'); }
  }
  return parts.join(' / ');
}

function stetchLogError(where, err) {
  stetchLog('오류 [' + where + '] ' + stetchDescribeError(err));
}

// ---------------------------------------------------------------- 파일 · HTTP

function stetchRemoveFile(path) {
  if (!path) return;
  try {
    if ($.NSFileManager.defaultManager.fileExistsAtPath(path)) {
      $.NSFileManager.defaultManager.removeItemAtPathError(path, null);
    }
  } catch (e) {
    stetchLog('PID 파일 삭제 생략(' + path + '): ' + stetchDescribeError(e));
  }
}

function stetchReadTextFile(path) {
  if (!path) return '';
  try {
    var text = $.NSString.stringWithContentsOfFileEncodingError(path, $.NSUTF8StringEncoding, null);
    if (text && !text.isNil) return String(text.js);
  } catch (e) {
    stetchLog('파일 읽기 실패(' + path + '): ' + stetchDescribeError(e));
  }
  return '';
}

// http://127.0.0.1:3056/ → http://127.0.0.1:3056
function stetchServerOrigin(url) {
  try {
    var text = String(url || '');
    var schemeAt = text.indexOf('://');
    var rest = schemeAt >= 0 ? text.substring(schemeAt + 3) : text;
    var slashAt = rest.indexOf('/');
    if (slashAt >= 0) rest = rest.substring(0, slashAt);
    return (schemeAt >= 0 ? text.substring(0, schemeAt + 3) : 'http://') + rest;
  } catch (e) {
    return 'http://127.0.0.1:3056';
  }
}

// 동기 GET — NSData 로 바로 읽는다(블록 인자 없음).
function stetchHttpGetJson(url) {
  try {
    var nsurl = $.NSURL.URLWithString(url);
    if (!nsurl) return null;
    var data = $.NSData.dataWithContentsOfURL(nsurl);
    if (!data || data.isNil || data.length === 0) return null;
    var text = $.NSString.alloc.initWithDataEncoding(data, $.NSUTF8StringEncoding);
    if (!text || text.isNil) return null;
    var raw = String(text.js);
    if (!raw) return null;
    try { return JSON.parse(raw); } catch (e) { return { body: raw }; }
  } catch (err) {
    stetchLog('GET 실패 ' + url + ': ' + stetchDescribeError(err));
    return null;
  }
}

// 동기 POST — NSURLConnection 동기 호출, 안 되면 curl(NSTask)로 한 번 더 시도한다.
function stetchHttpPost(url, bodyText) {
  var payload = bodyText || '{}';
  // 1) NSURLConnection 동기 요청
  try {
    var request = $.NSMutableURLRequest.requestWithURL($.NSURL.URLWithString(url));
    if (request) {
      try { request.setHTTPMethod('POST'); } catch (e0) {}
      try { request.setTimeoutInterval(2.0); } catch (e1) {}
      try { request.setValueForHTTPHeaderField('application/json', 'Content-Type'); } catch (e2) {}
      try { request.setHTTPBody($(payload).dataUsingEncoding($.NSUTF8StringEncoding)); } catch (e3) {}
      var data = $.NSURLConnection.sendSynchronousRequestReturningResponseError(request, null, null);
      if (data && !data.isNil) return true;
    }
  } catch (err) {
    stetchLog('POST(NSURLConnection) 실패 ' + url + ': ' + stetchDescribeError(err));
  }
  // 2) curl 로 재시도 (macOS 기본 curl 사용)
  try {
    var task = $.NSTask.alloc.init;
    task.setLaunchPath('/usr/bin/curl');
    var args = ['-fsS', '--max-time', '3', '-X', 'POST',
                '-H', 'Content-Type: application/json',
                '-d', payload, '-o', '/dev/null', url];
    try {
      task.setArguments(args);
    } catch (e4) {
      task.setArguments($(args));
    }
    try { task.setStandardError($.NSFileHandle.fileHandleWithNullDevice); } catch (e5) {}
    task.launch;
    task.waitUntilExit;
    var status = Number(task.terminationStatus);
    if (status === 0) return true;
    stetchLog('POST(curl) 종료코드 ' + status + ' — ' + url);
    return false;
  } catch (err2) {
    stetchLog('POST(curl) 실패 ' + url + ': ' + stetchDescribeError(err2));
    return false;
  }
}

// 이 창이 띄운 서버라면 종료를 요청한다(다른 창이 띄운 서버는 건드리지 않는다).
function stetchStopOwnServer(url, pidFile) {
  if (!pidFile) return;
  try {
    if (!$.NSFileManager.defaultManager.fileExistsAtPath(pidFile)) return;
  } catch (e) {
    return;
  }
  var origin = stetchServerOrigin(url);
  var expected = (stetchReadTextFile(pidFile) || '').replace(/[^0-9]/g, '');
  var ping = stetchHttpGetJson(origin + '/api/ping');
  if (expected && ping && ping.pid !== undefined && String(ping.pid) !== expected) {
    stetchLog('서버 pid 불일치(' + ping.pid + ' ≠ ' + expected + ') — 종료 요청 생략');
    stetchRemoveFile(pidFile);
    return;
  }
  stetchLog('백엔드 서버 종료 요청 (pid=' + (expected || '?') + ')');
  stetchHttpPost(origin + '/api/shutdown', '{}');
  stetchRemoveFile(pidFile);
}

// ---------------------------------------------------------------- 네이티브 창 구성

function stetchRegisterDelegate(name, methods) {
  try {
    ObjC.registerSubclass({
      name: name,
      superclass: 'NSObject',
      methods: methods
    });
  } catch (err) {
    stetchLog('delegate 클래스 등록 실패 (' + name + '): ' + stetchDescribeError(err));
    return null;
  }
  try {
    return $[name].alloc.init;
  } catch (err2) {
    stetchLog('delegate 생성 실패 (' + name + '): ' + stetchDescribeError(err2));
    return null;
  }
}

function stetchBuildMenu(app) {
  var mainMenu = $.NSMenu.alloc.init;

  // 1) Application 메뉴 — ⌘Q (terminate:)
  var appMenuItem = $.NSMenuItem.alloc.init;
  mainMenu.addItem(appMenuItem);
  var appMenu = $.NSMenu.alloc.init;
  appMenu.setTitle(STETCH_WINDOW_TITLE);
  appMenuItem.setSubmenu(appMenu);
  appMenu.addItemWithTitleActionKeyEquivalent('Stetch Figma Studio 숨기기', 'hide:', 'h');
  appMenu.addItem($.NSMenuItem.separatorItem);
  appMenu.addItemWithTitleActionKeyEquivalent('Stetch Figma Studio 종료', 'terminate:', 'q');

  // 2) Edit 메뉴 — ⌘Z, ⇧⌘Z, ⌘X, ⌘C, ⌘V, ⌘A
  //    WKWebView 에서 ⌘C/⌘V/⌘X/⌘A 가 동작하려면 이 항목들이 반드시 NSMenu 에 있어야 한다.
  var editMenuItem = $.NSMenuItem.alloc.init;
  mainMenu.addItem(editMenuItem);
  var editMenu = $.NSMenu.alloc.initWithTitle('편집');
  editMenuItem.setSubmenu(editMenu);
  editMenu.addItemWithTitleActionKeyEquivalent('실행 취소', 'undo:', 'z');
  var redoItem = editMenu.addItemWithTitleActionKeyEquivalent('다시 실행', 'redo:', 'z');
  try {
    redoItem.setKeyEquivalentModifierMask(
      $.NSEventModifierFlagCommand | $.NSEventModifierFlagShift);
  } catch (e) {}
  editMenu.addItem($.NSMenuItem.separatorItem);
  editMenu.addItemWithTitleActionKeyEquivalent('오려두기', 'cut:', 'x');
  editMenu.addItemWithTitleActionKeyEquivalent('복사하기', 'copy:', 'c');
  editMenu.addItemWithTitleActionKeyEquivalent('붙여넣기', 'paste:', 'v');
  editMenu.addItemWithTitleActionKeyEquivalent('모두 선택', 'selectAll:', 'a');

  // 3) Window 메뉴 — ⌘W (performClose:), ⌘M (performMiniaturize:)
  var windowMenuItem = $.NSMenuItem.alloc.init;
  mainMenu.addItem(windowMenuItem);
  var windowMenu = $.NSMenu.alloc.initWithTitle('윈도우');
  windowMenuItem.setSubmenu(windowMenu);
  windowMenu.addItemWithTitleActionKeyEquivalent('닫기', 'performClose:', 'w');
  windowMenu.addItemWithTitleActionKeyEquivalent('최소화', 'performMiniaturize:', 'm');
  windowMenu.addItemWithTitleActionKeyEquivalent('확대/축소', 'performZoom:', '');

  app.setMainMenu(mainMenu);
  return mainMenu;
}

// WKWebView 안에서 target="_blank" 나 바깥 사이트 링크를 누르면
// 페이지를 넘어가지 않고 백엔드 /api/open 을 통해 기본 브라우저로 연다.
function stetchLinkScriptSource() {
  return [
    '(function () {',
    '  function openExternal(url) {',
    '    try {',
    '      fetch("/api/open", {',
    '        method: "POST",',
    '        headers: { "Content-Type": "application/json" },',
    '        body: JSON.stringify({ url: String(url) })',
    '      });',
    '    } catch (e) {}',
    '  }',
    '  window.open = function (url) { if (url) openExternal(url); return null; };',
    '  document.addEventListener("click", function (event) {',
    '    var node = event.target;',
    '    while (node && node !== document) {',
    '      if (node.tagName === "A" && node.href) {',
    '        var target = node.getAttribute("target") || "";',
    '        var origin = "";',
    '        try { origin = new URL(node.href, location.href).origin; } catch (e) {}',
    '        if (target === "_blank" || (origin && origin !== location.origin)) {',
    '          event.preventDefault();',
    '          openExternal(node.href);',
    '        }',
    '        return;',
    '      }',
    '      node = node.parentNode;',
    '    }',
    '  }, true);',
    '})();'
  ].join('\n');
}

function stetchAttachLinkScript(config) {
  var userContent = config.userContentController;
  var userScript = $.WKUserScript.alloc.initWithSourceInjectionTimeForMainFrameOnly(
    stetchLinkScriptSource(),
    $.WKUserScriptInjectionTimeAtDocumentStart,
    false);
  userContent.addUserScript(userScript);
}

// 참고 이미지 <input type="file"> 을 누르면 macOS 파일 선택 창을 띄운다.
// (WKWebView 는 이 델리게이트가 없으면 파일 선택을 무시한다. 실패해도 창 자체는 계속 뜬다.)
function stetchAttachFilePicker(webView) {
  var uiDelegate = stetchRegisterDelegate('StetchUIDelegate', {
    'webView:runOpenPanelWithParameters:initiatedByFrame:completionHandler:': {
      types: ['void', ['id', 'id', 'id', 'id']],
      implementation: function (wv, parameters, frame, completionHandler) {
        var selected = null;
        try {
          var panel = $.NSOpenPanel.openPanel;
          panel.setAllowsMultipleSelection(true);
          panel.setCanChooseFiles(true);
          panel.setCanChooseDirectories(false);
          var response = panel.runModal;
          var okResponse = 1;
          try {
            okResponse = $.NSModalResponseOK;
          } catch (e0) {}
          if (okResponse === undefined || okResponse === null) okResponse = 1;
          if (response === okResponse) selected = panel.URLs;
        } catch (e) {
          selected = null;
        }
        try { completionHandler(selected); } catch (e2) {}
      }
    }
  });
  if (uiDelegate) {
    try {
      webView.setUIDelegate(uiDelegate);
      STETCH_KEEP.uiDelegate = uiDelegate;
    } catch (e) {
      stetchLog('파일 선택 델리게이트 연결 생략: ' + stetchDescribeError(e));
    }
  }
}

function stetchBuildWindow() {
  var styleMask = $.NSWindowStyleMaskTitled | $.NSWindowStyleMaskClosable |
                  $.NSWindowStyleMaskMiniaturizable | $.NSWindowStyleMaskResizable;
  var window = $.NSWindow.alloc.initWithContentRectStyleMaskBackingDefer(
    $.NSMakeRect(0, 0, STETCH_INITIAL_WIDTH, STETCH_INITIAL_HEIGHT),
    styleMask,
    $.NSBackingStoreBuffered,
    false);
  window.setTitle(STETCH_WINDOW_TITLE);
  window.setMinSize($.NSMakeSize(STETCH_MIN_WIDTH, STETCH_MIN_HEIGHT));
  window.setReleasedWhenClosed(false);
  window.center;
  return window;
}

function stetchBuildWebView(url) {
  var config = $.WKWebViewConfiguration.alloc.init;
  try {
    stetchAttachLinkScript(config);
  } catch (e) {
    stetchLog('외부 링크 스크립트 설정 생략: ' + stetchDescribeError(e));
  }
  var webView = $.WKWebView.alloc.initWithFrameConfiguration(
    $.NSMakeRect(0, 0, STETCH_INITIAL_WIDTH, STETCH_INITIAL_HEIGHT), config);
  if (!webView) throw new Error('WKWebView 생성 실패');
  webView.setAutoresizingMask($.NSViewWidthSizable | $.NSViewHeightSizable);
  try {
    webView.setAllowsBackForwardNavigationGestures(true);
  } catch (e1) {}
  return webView;
}

// ---------------------------------------------------------------- 폴백

function stetchBrowserFallback(url, pidFile, reason) {
  stetchLog('네이티브 창을 열 수 없어 브라우저로 엽니다 (사유: ' + reason + ')');
  try {
    var nsurl = $.NSURL.URLWithString(url);
    if (nsurl) $.NSWorkspace.sharedWorkspace.openURL(nsurl);
  } catch (e) {
    stetchLog('브라우저 열기 실패: ' + stetchDescribeError(e));
  }
  // 브라우저가 화면을 쓰는 동안에는 서버를 살려 둔다 → PID 파일은 넘기지 않는다.
  stetchRemoveFile(pidFile);
  return 0;
}

// ---------------------------------------------------------------- 실행

function run(argv) {
  var url = (argv && argv.length > 0 && argv[0]) ? String(argv[0]) : STETCH_DEFAULT_URL;
  var iconPath = (argv && argv.length > 1 && argv[1]) ? String(argv[1]) : '';
  var pidFile = (argv && argv.length > 2 && argv[2]) ? String(argv[2]) : '';

  stetchStage('start', 'url=' + url + ' pid=' + (pidFile || '(없음)'));

  // 1) Cocoa — 여기서 실패하면 이 스크립트로는 아무것도 할 수 없다(런처가 미리 점검한다).
  stetchStage('import-cocoa');
  try {
    ObjC.import('Cocoa');
    ObjC.import('Foundation');
  } catch (errImport) {
    stetchLogError('ObjC.import', errImport);
    throw new Error('Objective-C 브리지를 불러오지 못했습니다: ' + stetchDescribeError(errImport));
  }

  // WebKit 은 웹뷰를 만들 때 따로 불러온다.
  var app;
  try {
    app = $.NSApplication.sharedApplication;
    if (!app) throw new Error('NSApplication.sharedApplication 이 nil');
  } catch (err) {
    stetchLogError('NSApplication', err);
    return stetchBrowserFallback(url, pidFile, 'nsapplication');
  }

  // 2) Dock 에 일반 앱으로 표시 + 실행 준비(finishLaunching)를 먼저 끝낸다.
  stetchStage('activation-policy');
  try {
    app.setActivationPolicy(0); // 0 = NSApplicationActivationPolicyRegular
  } catch (err2) {
    stetchLogError('setActivationPolicy', err2);
    try {
      app.setActivationPolicy($.NSApplicationActivationPolicyRegular);
    } catch (err3) {
      stetchLogError('setActivationPolicy(fallback)', err3);
    }
  }

  stetchStage('finish-launching');
  try {
    app.finishLaunching;
  } catch (err4) {
    stetchLogError('finishLaunching', err4);
  }

  // 3) Dock 아이콘
  if (iconPath) {
    stetchStage('icon');
    try {
      var icon = $.NSImage.alloc.initWithContentsOfFile(iconPath);
      if (icon && !icon.isNil) app.setApplicationIconImage(icon);
    } catch (err5) {
      stetchLogError('아이콘', err5);
    }
  }

  // 4) 메뉴 (실패해도 창은 뜬다)
  stetchStage('menu');
  try {
    STETCH_KEEP.menu = stetchBuildMenu(app);
  } catch (err6) {
    stetchLogError('메뉴', err6);
  }

  // 5) 창
  stetchStage('window');
  var window;
  try {
    window = stetchBuildWindow();
    if (!window) throw new Error('NSWindow 생성 실패');
  } catch (err7) {
    stetchLogError('NSWindow', err7);
    return stetchBrowserFallback(url, pidFile, 'nswindow');
  }

  // 6) 웹뷰 (WebKit 로드 실패도 여기서 잡는다)
  stetchStage('webview');
  var webView;
  try {
    ObjC.import('WebKit');
    webView = stetchBuildWebView(url);
    window.contentView.addSubview(webView);
  } catch (err8) {
    stetchLogError('WKWebView', err8);
    return stetchBrowserFallback(url, pidFile, 'wkwebview');
  }

  stetchStage('file-picker');
  try {
    stetchAttachFilePicker(webView);
  } catch (err9) {
    stetchLogError('파일 선택', err9);
  }

  // 7) 창/앱 델리게이트 — 닫으면 앱 종료 + 이 창이 띄운 서버 정리
  stetchStage('delegate');
  var delegate = stetchRegisterDelegate('StetchAppDelegate', {
    'windowWillClose:': {
      types: ['void', ['id']],
      implementation: function (notification) {
        stetchLog('창 닫힘 — 서버 정리 후 앱 종료');
        try { stetchStopOwnServer(url, pidFile); } catch (e) {}
        pidFile = '';
        try {
          $.NSApplication.sharedApplication.terminate(null);
        } catch (e2) {}
      }
    },
    'applicationWillTerminate:': {
      types: ['void', ['id']],
      implementation: function (notification) {
        // ⌘Q 등 창을 닫지 않고 끝나는 경우에도 서버를 남기지 않는다.
        try { stetchStopOwnServer(url, pidFile); } catch (e) {}
        pidFile = '';
      }
    },
    'applicationShouldTerminateAfterLastWindowClosed:': {
      types: ['bool', ['id']],
      implementation: function (sender) {
        return true;
      }
    }
  });
  if (delegate) {
    try { window.setDelegate(delegate); } catch (err10) { stetchLogError('창 델리게이트', err10); }
    try { app.setDelegate(delegate); } catch (err11) { stetchLogError('앱 델리게이트', err11); }
    STETCH_KEEP.delegate = delegate;
  }

  // 8) 화면 로드
  stetchStage('load');
  try {
    var nsURL = $.NSURL.URLWithString(url);
    if (!nsURL) throw new Error('invalid url: ' + url);
    webView.loadRequest($.NSURLRequest.requestWithURL(nsURL));
  } catch (err12) {
    stetchLogError('loadRequest', err12);
    return stetchBrowserFallback(url, pidFile, 'load');
  }

  // 9) 창 표시 + 앞으로
  stetchStage('show');
  try {
    window.makeKeyAndOrderFront(window);
  } catch (err13) {
    stetchLogError('makeKeyAndOrderFront', err13);
  }
  try {
    app.activateIgnoringOtherApps(true);
  } catch (err14) {
    try { app.activate; } catch (err15) { stetchLogError('activate', err15); }
  }

  STETCH_KEEP.app = app;
  STETCH_KEEP.window = window;
  STETCH_KEEP.webView = webView;

  stetchStage('run', '창 열기 완료');
  try {
    app.run;
  } catch (err16) {
    stetchLogError('app.run', err16);
    return stetchBrowserFallback(url, pidFile, 'run');
  }
  stetchStage('end', '앱 종료');
  return 0;
}
