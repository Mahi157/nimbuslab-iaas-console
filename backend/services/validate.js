import systemParams from "../config/systemParams.js";
import { HttpError } from "../utils/httpError.js";

const NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9 _.-]{0,39}$/;

/** Validate a launch payload and coerce vCPU / RAM to integers. */
export function parseVmRequest(body) {
  const name = String(body?.name || "").trim();
  if (!NAME_PATTERN.test(name)) {
    throw new HttpError(
      400,
      "VM name must start with a letter or digit and be at most 40 characters (letters, digits, space, dot, underscore, hyphen)"
    );
  }

  const vcpu = Number(body?.vcpu);
  const ramGb = Number(body?.ramGb);
  const maxVcpu = systemParams.VCPU_PER_HOST;
  const maxRam = systemParams.RAM_GB_PER_HOST;

  if (!Number.isInteger(vcpu) || vcpu < 1 || vcpu > maxVcpu) {
    throw new HttpError(400, `vCPU must be an integer from 1 to ${maxVcpu}`);
  }
  if (!Number.isInteger(ramGb) || ramGb < 1 || ramGb > maxRam) {
    throw new HttpError(400, `RAM must be an integer from 1 to ${maxRam} GB`);
  }
  if (!systemParams.OS_IMAGES.includes(body?.osImage)) {
    throw new HttpError(400, "Unknown OS image");
  }

  return { name, vcpu, ramGb, osImage: body.osImage };
}

export function normalizeStateAction(value) {
  const raw = String(value || "").trim().toLowerCase();
  if (raw === "stop" || raw === "stopped") return "stop";
  if (raw === "start" || raw === "restart" || raw === "running") return "start";
  if (raw === "terminate" || raw === "terminated") return "terminate";
  throw new HttpError(400, "State must be stop, start, or terminate");
}
