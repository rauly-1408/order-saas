import { unstable_cache } from "next/cache";
import { prisma } from "@/app/lib/prisma";
import { imageUrl } from "@/app/lib/media";

export const storefrontMediaTag = (tenantId: string) => `storefront-media:${tenantId}`;

export function storefrontMediaVersions(tenantId: string, slug: string) {
  return unstable_cache(async () => {
    const files = await prisma.mediaFile.findMany({
      where: { tenantId, kind: "IMAGE", url: null },
      select: { id: true, imageVersion: true },
    });
    return Object.fromEntries<number>(files.map(({ id, imageVersion }) => [imageUrl(slug, id), imageVersion]));
  }, ["storefront-media", tenantId, slug], { revalidate: 300, tags: [storefrontMediaTag(tenantId)] })();
}
