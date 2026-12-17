// AAS QA k6 smoke test placeholder (activated once API load targets are defined in Prompt 29/30)
import http from 'k6/http';
import { check } from 'k6';

export const options = {
  vus: 1,
  iterations: 1,
};

export default function () {
  const apiUrl = __ENV.API_URL || 'http://localhost:3001';
  const res = http.get(`${apiUrl}/health`);
  check(res, { 'health status is 200': (r) => r.status === 200 });
}
