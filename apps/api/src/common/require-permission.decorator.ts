import { SetMetadata } from "@nestjs/common";
import type { Capability } from "./permissions.ts";

export const PERMISSION_METADATA_KEY = "requiredCapability";

/** Marks a route as requiring at least "own"-level access to `capability`. See PermissionGuard. */
export const RequirePermission = (capability: Capability) => SetMetadata(PERMISSION_METADATA_KEY, capability);
