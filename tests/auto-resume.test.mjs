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
import {creatorPlannerCheckpoint} from '../cloud/auto-resume.mjs';
test('creator planner recovery accepts exact single-batch and later structured failures only',()=>{
 const mission={exact:'Build a playable 3D scene',initial_tree:'a'.repeat(40)};
 const pending={schema:2,tasks:[],depths:[],completed:[],split_budget:5,tree:mission.initial_tree,batch:{index:0,total:1,needs_plan:true}};
 assert.equal(creatorPlannerCheckpoint(pending,mission,null),true);
 const error={stage:'planner',status:'failed',batch:1,error:'Planner rejected malformed output'};
 assert.equal(creatorPlannerCheckpoint(pending,mission,[error]),true);
 assert.equal(creatorPlannerCheckpoint(pending,mission,[{...error,status:'deferred'}]),false);
 assert.equal(creatorPlannerCheckpoint({...pending,tree:'b'.repeat(40)},mission,null),false);
 const multipart={...mission,exact:Array.from({length:7},(_,i)=>'- feature '+i).join('\n')};
 const receipt={status:'static_pass',commit:'c'.repeat(40)};
 const later={...pending,tree:'b'.repeat(40),completed:[receipt],batch:{index:1,total:2,needs_plan:true}};
 assert.equal(creatorPlannerCheckpoint(later,multipart,[receipt,{...error,batch:2}]),true);
 assert.equal(creatorPlannerCheckpoint(later,multipart,null),false);
 assert.equal(creatorPlannerCheckpoint(later,multipart,[{...error,batch:2}]),false);
 assert.equal(creatorPlannerCheckpoint(later,multipart,[receipt,error]),false);
});
import {resumeDelay,LOCAL_CHECKPOINT_PAUSE_MS,AUTO_PAUSE_MS} from '../cloud/auto-resume.mjs';
test('local process checkpoint is promptly eligible; real remote quota is not bypassed',()=>{
 assert.equal(resumeDelay('local_cpu_budget'),60000);
 assert.equal(resumeDelay('remote_quota'),AUTO_PAUSE_MS);
 assert.equal(resumeDelay('free_model_budget'),AUTO_PAUSE_MS);
 assert.ok(LOCAL_CHECKPOINT_PAUSE_MS<AUTO_PAUSE_MS);
});
