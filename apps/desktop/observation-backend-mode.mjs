// SPDX-License-Identifier: GPL-3.0-only
// Trusted process-start configuration, not renderer settings or tool arguments.
import path from 'node:path';
import { buildResidentObservation } from '../../integrations/desktop-actions/observation-provision.mjs';
import { NativeObservationBackend } from '../../integrations/desktop-actions/observation-backend.mjs';

// Provisional AD-0 age/read triggers, not a production SLO. No memory trigger yet.
const policy=Object.freeze({maxAgeMs:30000,maxReads:250,faultBaseMs:250,maxBackoffMs:4000,historyLimit:64});

export function selectObservationBackend({
  mode, root, platform=process.platform,
  build=buildResidentObservation, make=options=>new NativeObservationBackend(options),
}={}){
  if(mode===undefined||mode==='legacy')return null;
  if(mode!=='resident-read-only')throw Error('OBSERVATION_MODE_INVALID');
  if(platform!=='win32')throw Error('OBSERVATION_WINDOWS_REQUIRED');
  // Explicit opt-in only. Failure must not silently select legacy.
  const receipt=build(root,path.join(root,'.runtime','resident-observation'));
  const backend=make({receipt,policy});
  if(!backend||!['begin','read','end'].every(k=>typeof backend[k]==='function'))
    throw Error('OBSERVATION_BACKEND_INVALID');
  return backend;
}
