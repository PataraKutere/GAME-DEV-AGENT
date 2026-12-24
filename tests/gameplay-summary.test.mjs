import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validateGameplaySummary} from '../cloud/gameplay-summary.mjs';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
const good=()=>({schema:1,run_attempt:1,scope:'bounded_cases_only',candidate_sha256:'a'.repeat(64),evidence_sha256:'b'.repeat(64),cases:[{name:'Score',result:'passed',before:0,after:1}],repair:{state:'not_attempted',baseline:null}});
test('summary rejects fake scope, invalid values and inconsistent repair claims',()=>{
 assert.ok(validateGameplaySummary(good()));
 for(const s of [{...good(),scope:'full_gameplay'}, {...good(),run_attempt:0},{...good(),cases:[{name:'x',result:'unverified',before:0,after:null}]},{...good(),repair:{state:'accepted',baseline:{passed:1,failed:0,unverified:0}}},{...good(),repair:{state:'rejected',baseline:{passed:0,failed:1,unverified:0}}},{...good(),cases:[{name:'x',result:'passed',before:0,after:'bad\nvalue'}]}])assert.equal(validateGameplaySummary(s),null);
});
test('0012 migration preserves older job row and does not fabricate summary',()=>{
 const db=new DatabaseSync(':memory:');db.exec("CREATE TABLE jobs(id TEXT PRIMARY KEY,status TEXT); INSERT INTO jobs VALUES('old','verified');");
 db.exec(readFileSync(new URL('../cloud/migrations/0012-gameplay-summary.sql',import.meta.url),'utf8'));const row=db.prepare("SELECT * FROM jobs WHERE id='old'").get();
 assert.equal(row.status,'verified');assert.equal(row.gameplay_summary_json,null);assert.equal(row.gameplay_summary_attempt,null);db.close();
});
test('touch report is optional and distinguishes observed, absent and no motion',()=>{
 const touch={status:'observed',action:'move_right',new_moving:1,runtime_sha256:'c'.repeat(64)};
 assert.ok(validateGameplaySummary({...good(),touch}));
 assert.ok(validateGameplaySummary({...good(),touch:{...touch,action:"ui_up"}}));
 assert.ok(validateGameplaySummary({...good(),touch:{...touch,action:"ui_down"}}));
 assert.equal(validateGameplaySummary({...good(),touch:{...touch,action:"unrecognized"}}),null);
 assert.ok(validateGameplaySummary({...good(),touch:{...touch,status:'unsupported',new_moving:0}}));
 assert.equal(validateGameplaySummary({...good(),touch:{...touch,status:'no_motion'}}),null);
 assert.equal(validateGameplaySummary({...good(),touch:{...touch,runtime_sha256:'bad'}}),null);
 assert.equal(validateGameplaySummary({...good(),touch:{...touch,status:'observed',new_moving:0}}),null);
});
test('camera summary remains geometric and cannot assert rendered pixels',()=>{
 const camera={schema:1,before_meshes:2,after_meshes:2,controlled_mesh_bodies:1,near_follow_camera:false,rendered_pixels_verified:false,runtime_sha256:'c'.repeat(64)};
 assert.ok(validateGameplaySummary({...good(),camera}));
 assert.equal(validateGameplaySummary({...good(),camera:{...camera,rendered_pixels_verified:true}}),null);
 assert.equal(validateGameplaySummary({...good(),camera:{...camera,before_meshes:0}}),null);
 assert.equal(validateGameplaySummary({...good(),camera:{...camera,controlled_mesh_bodies:0}}),null);
 assert.ok(validateGameplaySummary({...good(),camera:{...camera,controlled_mesh_bodies:0,near_follow_camera:true}}));
});
test('motion proof distinguishes ongoing movement from response and binds the runtime receipt',()=>{
 const motion={responsive_moving:1,stable_baseline:2,ambient_moving:1,runtime_sha256:'c'.repeat(64)};
 assert.ok(validateGameplaySummary({...good(),motion}));
 assert.equal(validateGameplaySummary({...good(),motion:{...motion,responsive_moving:0}}),null);
 assert.equal(validateGameplaySummary({...good(),motion:{...motion,ambient_moving:3}}),null);
 const touch={status:'observed',action:'move_right',new_moving:1,runtime_sha256:'d'.repeat(64)};
 assert.equal(validateGameplaySummary({...good(),motion,touch}),null);
});
