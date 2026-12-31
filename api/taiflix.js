import { nodeWebRequest } from '../server-lib/site-app-gate.js';
import { serveTaiflix } from '../server-lib/taiflix.js';

export default function handler(req, res) {
  return serveTaiflix(nodeWebRequest(req), res);
}
