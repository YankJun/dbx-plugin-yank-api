import {readFileSync} from 'node:fs'
import {test} from 'node:test'
import assert from 'node:assert/strict'

test('商店本地化只允许名称和描述，版本说明在顶层',()=>{
  const metadata=JSON.parse(readFileSync(new URL('../.dbx-store.json',import.meta.url),'utf8'))
  assert.ok(metadata.releaseNotes.trim())
  for (const [locale,fields] of Object.entries(metadata.localizations||{})) {
    const unknown=Object.keys(fields).filter(key=>!['name','description'].includes(key))
    assert.deepEqual(unknown,[],locale)
  }
})
