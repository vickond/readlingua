from playwright.sync_api import sync_playwright
from pathlib import Path
import json
root=Path(__file__).resolve().parents[1]
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox']); page=b.new_page(viewport={'width':390,'height':844});page.on('pageerror',lambda e:print('PAGEERROR',e));
 # Isolated DOM with dictionary fetch and storage mocks; no external navigation.
 page.evaluate("""()=>{let m={};Object.defineProperty(window,'localStorage',{value:{getItem:k=>m[k]||null,setItem:(k,v)=>m[k]=v}});window.__disk=null;let db={transaction(){let tx={objectStore(){return {get(){let g={result:window.__disk};setTimeout(()=>g.onsuccess(),0);return g},put(v){setTimeout(()=>{window.__disk=v;tx.oncomplete?.()},0)}}}};return tx}};Object.defineProperty(window,'indexedDB',{value:{open(){let r={result:db};setTimeout(()=>r.onsuccess(),0);return r}}});} """)
 page.evaluate("d=>{window.fetch=async u=>({ok:true,json:async()=>d});}",json.loads((root/'lib/dict.json').read_text()))
 html=(root/'index.html').read_text().replace('<script src="./i18n.js"></script>', '<script>'+(root/'i18n.js').read_text()+'</script>')
 page.set_content(html,wait_until='domcontentloaded')
 page.wait_for_function('typeof IDB!=="undefined" && IDB.ready && BIG',timeout=8000)
 tests=[('bank','I deposited money at the bank.','банк'),('bank','She sat on the bank of the river.','берег'),('bank','We walked along the bank of the river.','берег'),('left','Turn left.','налево'),('left','I left home early.','уходить'),('improving','The patient is improving.','улучшаться'),('saw','He bought a saw.','пила'),('saw','I saw a bird.','видеть'),('running','She is running a business.','управлять'),('cold','She has a cold.','простуда'),('cold','The water is cold.','холодный'),('discharge','The doctor will discharge the patient.','выписывать'),('discharge','The wound has purulent discharge.','гной'),('building','They are building a house.','строить'),('building','The building is very old.','здание'),('meeting','We have a meeting tomorrow.','встреча')]
 for word,ctx,want in tests:
  r=page.evaluate('async ([w,c])=>{await showLookup(w,c);return [lookup.en,lookup.ru,lookup.key]}',[word,ctx]);print('PASS' if want in r[1] else 'FAIL',word,ctx,r);assert want in r[1], (word,ctx,r)
 assert page.evaluate('groupEntries("bank").length===2 && getCard("bank#2").examples.includes("We walked along the bank of the river.") && !getCard("bank").examples?.length')
 print('PASS bank sense routing')
 result=page.evaluate('[["They account for the increase.","account"],["She will undergo surgery.","undergo"],["Irrespective of age.","irrespective"],["They are likely to agree.","likely"]].map(([c,w])=>phrasesIn(c,w))')
 assert all(x in y for x,y in zip(["account for","undergo surgery","irrespective of","be likely to"],result));print("PASS phrase detection",result)
 result=page.evaluate('''()=>{let [k,c]=groupEntries('bank').find(([k,c])=>c.ru.includes('берег'));openEdit(c,k);$('editRu').value='берег реки';$('editForm').onsubmit({preventDefault(){}});return groupEntries('bank').map(([k,c])=>[k,c.ru])}''')
 assert result==[['bank','банк'],['bank#2','берег реки']];print('PASS edit separate sense')
 page.wait_for_function('IDB.pending===0');assert page.evaluate('async()=>JSON.parse(await idbRead()).cards["bank#2"].ru')=='берег реки';print('PASS mock IDB write')
 b.close()
