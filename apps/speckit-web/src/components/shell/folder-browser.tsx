import { Badge } from "@astryxdesign/core/Badge";
import { BreadcrumbItem, Breadcrumbs } from "@astryxdesign/core/Breadcrumbs";
import { Center } from "@astryxdesign/core/Center";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { List, ListItem } from "@astryxdesign/core/List";
import { ScrollableArea } from "@astryxdesign/core/ScrollableArea";
import { Spinner } from "@astryxdesign/core/Spinner";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { ArrowUp, Folder, FolderGit2, House } from "lucide-react";
import { folderBreadcrumbs } from "./project-path-check";
import type { FolderListingState } from "./use-add-project-folders";

const LIST_HEIGHT = 280;

interface FolderBrowserProps extends FolderListingState {
  onNavigate: (folderPath: string) => void;
}

/** A navigable list of the server's folders; Spec Kit projects are marked. */
export function FolderBrowser({ listing, isLoading, error, onNavigate }: FolderBrowserProps) {
  return (
    <VStack gap={2}>
      <HStack gap={1} align="center">
        <IconButton
          label="Home folder"
          tooltip="Home"
          size="sm"
          variant="ghost"
          icon={<Icon icon={House} size="sm" />}
          isDisabled={!listing}
          onClick={() => listing && onNavigate(listing.home)}
        />
        <IconButton
          label="Parent folder"
          tooltip="Up one folder"
          size="sm"
          variant="ghost"
          icon={<Icon icon={ArrowUp} size="sm" />}
          isDisabled={!listing?.parent}
          onClick={() => listing?.parent && onNavigate(listing.parent)}
        />
        {listing && (
          <Breadcrumbs label="Current folder" variant="supporting">
            {folderBreadcrumbs(listing.path).map((crumb, index, all) => (
              <BreadcrumbItem
                key={crumb.path}
                isCurrent={index === all.length - 1}
                onClick={index === all.length - 1 ? undefined : () => onNavigate(crumb.path)}
              >
                {crumb.label}
              </BreadcrumbItem>
            ))}
          </Breadcrumbs>
        )}
      </HStack>
      <ScrollableArea label="Folders" height={LIST_HEIGHT}>
        <FolderList listing={listing} isLoading={isLoading} error={error} onNavigate={onNavigate} />
      </ScrollableArea>
    </VStack>
  );
}

function FolderList({ listing, isLoading, error, onNavigate }: FolderBrowserProps) {
  if (error) {
    return (
      <Center height={LIST_HEIGHT} padding={4}>
        <Text color="secondary">{error}</Text>
      </Center>
    );
  }
  if (!listing || (isLoading && listing.entries.length === 0)) {
    return (
      <Center height={LIST_HEIGHT}>
        <Spinner size="md" label="Loading folders…" />
      </Center>
    );
  }
  if (listing.entries.length === 0) {
    return (
      <Center height={LIST_HEIGHT} padding={4}>
        <Text color="secondary">No subfolders here.</Text>
      </Center>
    );
  }
  return (
    <List density="compact">
      {listing.entries.map((entry) => (
        <ListItem
          key={entry.path}
          label={entry.name}
          startContent={<Icon icon={entry.hasSpecify ? FolderGit2 : Folder} size="sm" color={entry.hasSpecify ? "accent" : "secondary"} />}
          endContent={entry.hasSpecify ? <Badge label="Spec Kit" variant="success" /> : undefined}
          onClick={() => onNavigate(entry.path)}
        />
      ))}
      {listing.isTruncated && (
        <ListItem label={<Text type="supporting" color="secondary">Showing the first {listing.entries.length} folders</Text>} />
      )}
    </List>
  );
}
