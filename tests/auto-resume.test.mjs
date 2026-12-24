import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {autoPreference,quotaKind} from '../cloud/auto-resume.mjs';
test('0013 adds bounded opt-in but never automatically enrolls legacy jobs',()=>{
 const d=new DatabaseSync(':memory:');d.exec("CREATE TABLE jobs(id TEXT PRIMARY KEY,status TEXT); INSERT INTO jobs VALUES('old','waiting_quota');");
 d.exec(readFileSync(new URL('../cloud/migrations/0013-auto-resume.sql',import.meta.url),'utf8'));
 const row=d.prepare("SELECT * FROM jobs WHERE id='old'").get();assert.equal(row.status,'waiting_quota');assert.equal(row.auto_resume_budget,0);assert.equal(row.auto_resume_due_at,null);d.close();
 assert.deepEqual(autoPreference(false,123),[0,null]);assert.deepEqual(autoPreference(true,123),[2,86400123]);assert.equal(quotaKind('made-up'),'unknown');
});
