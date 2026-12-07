import { normalizeImageRef, shortImageId } from '@mediforce/platform-core';
import { emitAudit } from '../../audit-helpers';
import { PreconditionFailedError } from '../../errors';
import type { CallerScope } from '../../repositories/index';
import type {
  DeleteDockerImageInput,
  DeleteDockerImageOutput,
} from '../../contract/docker-images';
import { REMOVE_OWN_IMAGES_HINT } from '../../contract/deployment-admins';
import { assertDeploymentAdmin } from '../system/_deployment-admins';
import { fetchDaemonImages } from '../system/_docker';
import { assertNoLiveImagePins } from '../workflows/_image-pins';

/** A reference that *may* name an image by id rather than by repository and
 *  tag — `docker rmi` accepts any unambiguous prefix, with or without the
 *  algorithm. Only "may": `facade` is a legal repository name and legal hex,
 *  and nothing in the reference distinguishes them, which is why the id
 *  reading widens the scan rather than replacing it. */
const IMAGE_ID_REFERENCE = /^(?:sha256:)?[0-9a-f]{6,64}$/;

/**
 * Every tag a delete of `imageId` would take with it, and whether that answer
 * is complete.
 *
 * `imageId` is an id or a `name:tag` — both have always been accepted — while
 * the pin scan asks about tags. The reference itself is always a needle:
 * `docker rmi foo` removes `foo:latest`, and that holds whatever the daemon
 * says. An id carries no tag of its own, so its tags have to be read off the
 * daemon listing, and `docker rmi <id>` takes all of them — a scan that weighed
 * only the first would miss a step pinned to the second.
 *
 * `complete: false` is a listing that could not be read, not an image with no
 * tags. `fetchDaemonImages` degrades an unreachable daemon to an empty listing
 * (ADR-0022 decision 2), which is the right answer for a read and, taken at
 * face value here, the same fail-open this check exists to close (#1375). The
 * caller decides what to do about it, so a reference that is pinned outright
 * still gets the refusal that names the workflow.
 */
async function tagsNamedBy(
  imageId: string,
): Promise<{ tags: string[]; complete: boolean }> {
  const tags = new Set<string>([normalizeImageRef(imageId)]);
  if (!IMAGE_ID_REFERENCE.test(imageId)) return { tags: [...tags], complete: true };

  const listing = await fetchDaemonImages();
  for (const image of listing.images) {
    if (image.repository === '<none>' || image.tag === '<none>') continue;
    if (!shortImageId(image.id).startsWith(shortImageId(imageId))) continue;
    tags.add(`${image.repository}:${image.tag}`);
  }
  return { tags: [...tags], complete: listing.available };
}

/** Admin → Infrastructure's delete and `mediforce system rmi`: deployment admins only (ADR-0036). */
export async function deleteDockerImage(
  input: DeleteDockerImageInput,
  scope: CallerScope,
): Promise<DeleteDockerImageOutput> {
  await assertDeploymentAdmin(
    scope,
    'Removing images from the shared daemon',
    REMOVE_OWN_IMAGES_HINT,
  );
  return removeDaemonImage(input, scope);
}

/**
 * The one code path that destroys an image, without the deployment-admin
 * gate: the catalog's "delete with images" gates on its own workspace admin
 * and reaches here, so it cannot drift from Infrastructure's delete on the
 * `_system` audit, the live-pin refusal or the unconfigured-deployment error.
 */
export async function removeDaemonImage(
  input: DeleteDockerImageInput,
  scope: CallerScope,
): Promise<DeleteDockerImageOutput> {
  const deleter = scope.system.dockerImages;
  if (deleter === null) {
    throw new PreconditionFailedError(
      'Docker image deletion is not configured in this deployment',
    );
  }

  // Whoever reaches here — a deployment admin, or a workspace admin deleting
  // their catalog entry with images — can still name an image some other
  // workspace's steps run on. What
  // stands between a stray `mediforce system rmi` and 400 steps failing at
  // container start is this check (#1375). It reads every definition in the
  // deployment, which is what makes it sound and what makes it worth doing
  // once per image rather than once per caller.
  const named = await tagsNamedBy(input.imageId);
  await assertNoLiveImagePins(named.tags, scope);
  if (named.complete === false) {
    // The scan above cleared what this reference names; it could not see the
    // other tags the same id carries, and refusing beats guessing at them.
    // `system rmi` can name the image as `repository:tag` instead, which needs
    // no listing; Admin → Infrastructure has only the id, and a retry once the
    // daemon answers is the way through.
    throw new PreconditionFailedError(
      'Cannot tell which workflows run on this image: the daemon image listing is unavailable, ' +
        'so the other tags on this image id cannot be checked. Retry, or delete it as repository:tag.',
    );
  }

  const result = await deleter.delete(input.imageId);

  await emitAudit(scope.system.audit, scope.caller, {
    action: 'docker_image.deleted',
    namespace: '_system',
    description: `Deleted docker image ${input.imageId}`,
    entityType: 'docker_image',
    entityId: input.imageId,
    basis: 'api-call',
    inputSnapshot: { imageId: input.imageId },
    outputSnapshot: { ...result },
  });

  return result;
}
