// Hashes of the canonical locked manifest, independently computed by the runner.
export const TEMPLATE_2D='26dc27b6375bc7f9ab6676594bc9d0eeb3e5f8924d8fe9e893b780b089b7f1f1';
export const TEMPLATE_3D='b62b00afc55a685aaaf06f78b45ca02a919d068c968860052cb389f704bf193b';
export function profileOf(job){
 let snapshot={};try{snapshot=JSON.parse(job?.dispatch_inputs_json||'{}')||{};}catch{}
 return snapshot.template_profile==='3d_starter'||job?.error_template_version===TEMPLATE_3D?'3d_starter':'green2d';
}
export const profileVersion=job=>profileOf(job)==='3d_starter'?TEMPLATE_3D:TEMPLATE_2D;
export const proofMatchesJob=(proof,job)=>profileOf(job)==='3d_starter'?proof?.schema===2&&proof.profile==='3d_starter'&&proof.template_version===TEMPLATE_3D&&proof.scene_3d===true:proof?.schema===1;
export const proofMatchesWorkflow=(proof,workflow)=>workflow==='green3d-acceptance.yml'?proofMatchesJob(proof,{error_template_version:TEMPLATE_3D}):workflow==='green2d-acceptance.yml'?proof?.schema===1:true;
