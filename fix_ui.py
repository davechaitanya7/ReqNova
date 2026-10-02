import sys

def fix_css():
    with open('src/renderer/style.css', 'r', encoding='utf-8') as f:
        css = f.read()

    # Make WS textarea resizable upwards/downwards indefinitely
    css = css.replace('max-height:180px', '/*max-height:180px*/')

    with open('src/renderer/style.css', 'w', encoding='utf-8') as f:
        f.write(css)

def fix_js():
    with open('src/renderer/app.js', 'r', encoding='utf-8') as f:
        js = f.read()

    # Fix Settings Button Issue
    js = js.replace(
        "document.getElementById('st-timeout-enabled').checked = te;",
        "// document.getElementById('st-timeout-enabled').checked = te;"
    )
    js = js.replace(
        "document.getElementById('st-timeout').disabled   = !te;",
        "// document.getElementById('st-timeout').disabled   = !te;"
    )
    js = js.replace(
        "appSettings.timeoutEnabled   = document.getElementById('st-timeout-enabled').checked;",
        "appSettings.timeoutEnabled   = true;"
    )

    # Add Search Button to HTTP Request Body
    old_beautify = '<button class="btn-ghost" id="beautify-btn" onclick="beautify()" style="font-size:11px;display:${t.bodyType===\'raw\'?\'\':\'none\'}">✦ Beautify</button>'
    new_beautify = old_beautify + '\n          <button class="btn-ghost" id="req-search-btn" onclick="toggleReqSearch()" style="font-size:11px;display:${(t.bodyType===\'raw\'||t.bodyType===\'GraphQL\')?\'\':\'none\'}">🔍 Search</button>'
    js = js.replace(old_beautify, new_beautify)

    # Add Search Button to WebSocket Message Tab
    old_ws_send = '<span style="font-size:11px;color:var(--text3);margin-right:auto">Press Ctrl+Enter to send message</span>'
    new_ws_send = '<span style="font-size:11px;color:var(--text3);margin-right:auto">Press Ctrl+Enter to send message</span>\n            <button class="btn-ghost" onclick="toggleReqSearch()" style="font-size:11px;margin-right:10px">🔍 Search</button>'
    js = js.replace(old_ws_send, new_ws_send)

    # Inject ReqSearch logic
    req_search_logic = '''
// ─── REQUEST SEARCH ─────────────────────────────────────────
function toggleReqSearch() {
  const isWs = document.getElementById('ws-inp') !== null;
  let ta = null;
  if (isWs) {
    ta = document.getElementById('ws-inp');
  } else {
    const rawBody = document.getElementById('raw-body');
    const gqlBody = document.getElementById('gql-query');
    if (rawBody && !rawBody.classList.contains('hidden')) {
      ta = rawBody;
    } else if (gqlBody && gqlBody.offsetWidth > 0) {
      ta = gqlBody;
    }
  }
  
  if (!ta) return;
  const query = prompt('Enter text to search in Request/Message:');
  if (!query) return;
  
  const text = ta.value;
  let idx = text.indexOf(query, ta.selectionEnd);
  if (idx === -1) {
    idx = text.indexOf(query); // loop back
  }
  
  if (idx !== -1) {
    ta.focus();
    ta.setSelectionRange(idx, idx + query.length);
    // Scroll to position
    const lines = text.substr(0, idx).split('\\n').length;
    ta.scrollTop = Math.max(0, (lines - 1) * 15 - 30);
  } else {
    toast('No matches found in request body.', 'info');
  }
}
'''
    js = js.replace('// ─── RESPONSE SEARCH', req_search_logic + '\n// ─── RESPONSE SEARCH')

    with open('src/renderer/app.js', 'w', encoding='utf-8') as f:
        f.write(js)

fix_css()
fix_js()
print('Fixes applied!')
