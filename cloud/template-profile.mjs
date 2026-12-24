// Exact immutable locked manifests; historical APKs remain valid at their version.
export const TEMPLATE_2D='26dc27b6375bc7f9ab6676594bc9d0eeb3e5f8924d8fe9e893b780b089b7f1f1';
export const TEMPLATE_3D_V1='b62b00afc55a685aaaf06f78b45ca02a919d068c968860052cb389f704bf193b';
export const TEMPLATE_3D_V2='d1e654401cdf37ea8c5c7ec5b7cc7ace5c3354f724a83f5fbcbe8daf4630bd96';
export const TEMPLATE_3D_V3='e16496be9c94b7ffede5c9aa31cc44e9f62b9fdfa5e7a2616df4f7c6ca276099';
export const TEMPLATE_3D_V4='ef2c488c27e8b698ab68341418c1ff1c8d52d665ffaa681b5fc6bca461adfe54';
export const TEMPLATE_3D='0be3bcebe210f604b89c5cd16d4a71be925741cd613a5e0e3867cee569667e94';
export const TEMPLATE_CREATOR_3D='d9822bf0ccace84913aa95f6de1cd22bc2a824dd7757c6891c6fb38a6b77bc83';
export const isCreatorVersion=v=>v===TEMPLATE_CREATOR_3D;
export const is3dVersion=v=>v===TEMPLATE_3D||v===TEMPLATE_3D_V1||v===TEMPLATE_3D_V2||v===TEMPLATE_3D_V3||v===TEMPLATE_3D_V4;
function snapshotOf(job){try{return JSON.parse(job?.dispatch_inputs_json||'{}')||{};}catch{return {};}}
export function profileOf(job){const declared=snapshotOf(job).template_profile;if(declared==='creator3d'||isCreatorVersion(job?.error_template_version))return 'creator3d';return declared==='3d_starter'||is3dVersion(job?.error_template_version)?'3d_starter':'green2d';}
export function profileVersion(job){
 if(profileOf(job)==='creator3d')return TEMPLATE_CREATOR_3D;
 if(profileOf(job)!=='3d_starter')return TEMPLATE_2D;
 if(is3dVersion(job?.error_template_version))return job.error_template_version;
 const pinned=snapshotOf(job).template_version;
 return is3dVersion(pinned)?pinned:TEMPLATE_3D;
}
const valid3d=p=>p?.schema===2&&p.profile==='3d_starter'&&is3dVersion(p.template_version)&&p.scene_3d===true;
export const validCreator3d=p=>p?.schema===3&&p.profile==='creator3d'&&isCreatorVersion(p.template_version)&&p.scene_3d===true&&p.source_changed===true&&p.input_observed===true;
export const proofMatchesJob=(proof,job)=>{
 const profile=profileOf(job);
 if(profile==='creator3d'){
  const s=snapshotOf(job);
  return validCreator3d(proof)&&s.template_profile==='creator3d'&&s.template_version===TEMPLATE_CREATOR_3D&&job?.error_template_version===TEMPLATE_CREATOR_3D;
 }
 return profile==='3d_starter'?valid3d(proof)&&proof.template_version===profileVersion(job):proof?.schema===1;
};
export const proofMatchesWorkflow=(proof,workflow)=>workflow==='green3d-acceptance.yml'?valid3d(proof):workflow==='green2d-acceptance.yml'?proof?.schema===1:true;
