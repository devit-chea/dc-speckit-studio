import { Card } from "@astryxdesign/core/Card";
import { HStack } from "@astryxdesign/core/HStack";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { VStack } from "@astryxdesign/core/VStack";

const PHASE_CHIP_WIDTHS = [112, 88, 80, 64, 96, 72, 92, 104, 96];

/**
 * Stand-in for the spec canvas while a project's status loads for the first time. It has
 * the same sections and sizes as the real panel, so nothing jumps when the content arrives.
 */
export function CanvasSkeleton() {
  return (
    <VStack gap={5} aria-busy="true" aria-label="Loading spec workspace">
      <VStack gap={3}>
        <Skeleton width={48} height={16} index={0} />
        <HStack gap={2} align="center">
          <Skeleton height={40} index={1} />
          <Skeleton width={40} height={40} index={1} />
        </HStack>
        <Skeleton width={96} height={16} index={2} />
        <Skeleton height={8} radius="rounded" index={2} />
      </VStack>

      <Card variant="muted" padding={4}>
        <VStack gap={2}>
          <Skeleton width={80} height={16} index={3} />
          <Skeleton width="85%" height={18} index={3} />
          <Skeleton width="70%" height={14} index={4} />
          <Skeleton height={36} radius="rounded" index={4} />
        </VStack>
      </Card>

      <VStack gap={3}>
        <Skeleton width={64} height={16} index={5} />
        <HStack gap={2} wrap="wrap">
          {PHASE_CHIP_WIDTHS.map((width, index) => (
            <Skeleton key={index} width={width} height={26} radius="rounded" index={5 + Math.floor(index / 3)} />
          ))}
        </HStack>
      </VStack>
    </VStack>
  );
}
