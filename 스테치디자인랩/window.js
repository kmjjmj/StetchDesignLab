// Stetch Figma Studio — macOS 자체 네이티브 창 (WKWebView)
// macOS 내장 osascript -l JavaScript (JXA) 로 실행된다. Xcode CLT·외부 패키지 불필요.
//
// 사용: osascript -l JavaScript window.js "http://127.0.0.1:3056/" "/path/StetchFigmaStudio.icns"

ObjC.import('Cocoa');
ObjC.import('WebKit');

var STETCH_WINDOW_TITLE = 'Stetch Figma Studio';
var STETCH_DEFAULT_URL = 'http://127.0.0.1:3056/';
var STETCH_INITIAL_WIDTH = 1040;
var STETCH_INITIAL_HEIGHT = 780;
var STETCH_MIN_WIDTH = 420;
var STETCH_MIN_HEIGHT = 600;

// 델리게이트·창·웹뷰가 실행 중 수거되지 않도록 붙잡아 둔다.
var STETCH_KEEP = {};

function stetchRegisterDelegate(name, methods) {
  try {
    ObjC.registerSubclass({
      name: name,
      superclass: 'NSObject',
      methods: methods
    });
  } catch (err) {
    console.log('delegate 등록 실패 (' + name + '): ' + err);
    return null;
  }
  try {
    return $[name].alloc.init;
  } catch (err2) {
    console.log('delegate 생성 실패 (' + name + '): ' + err2);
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
          if (okResponse === undefined) okResponse = 1;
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
      console.log('파일 선택 델리게이트 연결 생략: ' + e);
    }
  }
}

function stetchBuildWindow(app) {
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

function run(argv) {
  var url = (argv && argv.length > 0 && argv[0]) ? String(argv[0]) : STETCH_DEFAULT_URL;
  var iconPath = (argv && argv.length > 1 && argv[1]) ? String(argv[1]) : '';

  var app = $.NSApplication.sharedApplication;
  try {
    app.setActivationPolicy($.NSApplicationActivationPolicyRegular);
  } catch (e) {
    console.log('activation policy 설정 생략: ' + e);
  }

  // Dock 아이콘 — 번들에 들어 있는 앱 아이콘(.icns)을 쓴다.
  if (iconPath) {
    try {
      var icon = $.NSImage.alloc.initWithContentsOfFile(iconPath);
      if (icon) app.setApplicationIconImage(icon);
    } catch (e) {
      console.log('아이콘 설정 생략: ' + e);
    }
  }

  var mainMenu = stetchBuildMenu(app);
  var window = stetchBuildWindow(app);

  // WKWebView 설정
  var config = $.WKWebViewConfiguration.alloc.init;
  try {
    stetchAttachLinkScript(config);
  } catch (e) {
    console.log('외부 링크 스크립트 설정 생략: ' + e);
  }

  var webView = $.WKWebView.alloc.initWithFrameConfiguration(
    $.NSMakeRect(0, 0, STETCH_INITIAL_WIDTH, STETCH_INITIAL_HEIGHT), config);
  webView.setAutoresizingMask($.NSViewWidthSizable | $.NSViewHeightSizable);
  try {
    webView.setAllowsBackForwardNavigationGestures(true);
  } catch (e) {}
  window.contentView.addSubview(webView);

  stetchAttachFilePicker(webView);

  // 창 닫기(⌘W 포함) → 앱 종료. ⌘Q 는 Application 메뉴의 terminate: 가 처리한다.
  var windowDelegate = stetchRegisterDelegate('StetchWindowDelegate', {
    'windowWillClose:': {
      types: ['void', ['id']],
      implementation: function (notification) {
        try {
          $.NSApplication.sharedApplication.terminate(null);
        } catch (e) {}
      }
    },
    'applicationShouldTerminateAfterLastWindowClosed:': {
      types: ['bool', ['id']],
      implementation: function (sender) {
        return true;
      }
    }
  });
  if (windowDelegate) {
    try { window.setDelegate(windowDelegate); } catch (e) {}
    try { app.setDelegate(windowDelegate); } catch (e) {}
  }

  var nsURL = $.NSURL.URLWithString(url);
  if (!nsURL) {
    throw new Error('invalid url: ' + url);
  }
  webView.loadRequest($.NSURLRequest.requestWithURL(nsURL));

  window.makeKeyAndOrderFront(window);
  try {
    app.activateIgnoringOtherApps(true);
  } catch (e) {
    try { app.activate; } catch (e2) {}
  }

  // 실행 중 수거되지 않도록 보관
  STETCH_KEEP.app = app;
  STETCH_KEEP.window = window;
  STETCH_KEEP.webView = webView;
  STETCH_KEEP.menu = mainMenu;
  STETCH_KEEP.windowDelegate = windowDelegate;

  console.log('네이티브 창 열기: ' + url);
  app.run;
  return 0;
}
