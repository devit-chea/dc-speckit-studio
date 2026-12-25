import { Badge } from "@astryxdesign/core/Badge";
import { Collapsible } from "@astryxdesign/core/Collapsible";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { StackItem } from "@astryxdesign/core/Layout";
import { List, ListItem } from "@astryxdesign/core/List";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Toolbar } from "@astryxdesign/core/Toolbar";
import { VStack } from "@astryxdesign/core/VStack";
import { FileCode2, RefreshCw, Search } from "lucide-react";
import { useState } from "react";

interface SharedDocumentNavigatorProps {
  feature: string;
  files: string[];
  activeFile: string | null;
  onSelectFile: (file: string) => void;
  onRefresh: () => void;
}

export function SharedDocumentNavigator(props: SharedDocumentNavigatorProps) {
  const [filter, setFilter] = useState("");
  const query = filter.trim().toLowerCase();
  const visibleFiles = props.files.filter((f) => !query || f.toLowerCase().includes(query));

  return (
    <VStack height="100%">
      <Toolbar
        label="Shared documents actions"
        size="sm"
        startContent={<Text weight="semibold">Documents</Text>}
        endContent={
          <IconButton
            label="Refresh documents"
            tooltip="Refresh"
            size="sm"
            variant="ghost"
            icon={<Icon icon={RefreshCw} size="sm" />}
            onClick={props.onRefresh}
          />
        }
      />
      <VStack paddingInline={3} paddingBlockEnd={2}>
        <TextInput
          label="Filter documents"
          isLabelHidden
          size="sm"
          value={filter}
          onChange={setFilter}
          placeholder="Filter documents"
          startIcon={<Icon icon={Search} size="xsm" />}
          hasClear
        />
      </VStack>
      <StackItem size="fill" isScrollable>
        <VStack gap={3} paddingInline={3} paddingBlockEnd={4}>
          <Collapsible
            defaultIsOpen
            chevronPosition="start"
            trigger={
              <HStack gap={2} align="center">
                <Text type="label" color="secondary" maxLines={1}>
                  {props.feature}
                </Text>
                {visibleFiles.length > 0 && <Badge label={String(visibleFiles.length)} variant="neutral" />}
              </HStack>
            }
          >
            {visibleFiles.length === 0 ? (
              <VStack paddingInline={2} paddingBlock={1}>
                <Text type="supporting" color="secondary">
                  {query ? "No matching files." : "This feature has no files yet."}
                </Text>
              </VStack>
            ) : (
              <List density="compact">
                {visibleFiles.map((file) => (
                  <ListItem
                    key={file}
                    label={file}
                    startContent={<Icon icon={FileCode2} size="xsm" color="secondary" />}
                    isSelected={file === props.activeFile}
                    onClick={() => props.onSelectFile(file)}
                  />
                ))}
              </List>
            )}
          </Collapsible>
        </VStack>
      </StackItem>
    </VStack>
  );
}
