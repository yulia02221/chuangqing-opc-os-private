import { useId, useState, type CSSProperties } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ChevronDown, GripVertical } from "lucide-react";
import { closestCenter, DndContext, KeyboardSensor, MouseSensor, TouchSensor, useSensor, useSensors } from "@dnd-kit/core";
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { linkTo, type SectionId, type sections } from "./model";
import { useNavigationPreferences } from "./navigationPreferences";
import { teamTabOrder } from "./team-routes";

type Section = (typeof sections)[number];

function SectionItem({ section, selected, expanded, tab, toggle, follow }: {
  section: Section;
  selected: boolean;
  expanded: boolean;
  tab?: number;
  toggle: () => void;
  follow?: () => void;
}) {
  const panelId = useId();
  const { setNodeRef, setActivatorNodeRef, attributes, listeners, transform, transition, isDragging } = useSortable({ id: section.id });
  const order = section.id === "team" ? teamTabOrder : section.tabs.map((_, index) => index);
  const activeSlot = order.findIndex(index => index === tab);

  return (
    <div ref={setNodeRef} className="opc-nav-section" data-active={selected || undefined} data-dragging={isDragging || undefined}
      style={{ transform: CSS.Translate.toString(transform), transition }}>
      <div className="opc-nav-primary">
        <button type="button" className="opc-nav-group" aria-expanded={expanded} aria-controls={panelId} onClick={toggle}>
          <section.icon size={17} aria-hidden="true" />
          <span>{section.label}</span>
          <ChevronDown className="opc-nav-chevron" size={14} aria-hidden="true" />
        </button>
        <button type="button" className="opc-nav-sort" ref={setActivatorNodeRef} {...attributes} {...listeners}
          aria-label={"调整顺序：" + section.label} title="拖动调整顺序">
          <GripVertical size={15} aria-hidden="true" />
        </button>
      </div>
      <div id={panelId} className="opc-nav-children" data-open={expanded} data-current={selected && activeSlot >= 0 || undefined}
        style={{ "--opc-nav-active-slot": Math.max(0, activeSlot) } as CSSProperties} inert={!expanded} aria-hidden={!expanded}>
        <ul aria-label={section.label + "的二级导航"}>
          {order.map(index => (
            <li key={index}>
              <Link to={linkTo(section.id, index)} aria-current={selected && tab === index ? "page" : undefined} onClick={follow}>
                {section.tabs[index]}
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export function WorkspaceSections({ current, tab, onFollow, drawer }: {
  current?: SectionId; tab?: number; onFollow?: () => void; drawer?: boolean;
}) {
  const { ordered, saveOrder } = useNavigationPreferences();
  const navigate = useNavigate();
  const [disclosure, setDisclosure] = useState<{ section?: SectionId; expanded?: SectionId }>();
  const expanded = disclosure?.section === current ? disclosure?.expanded : current;
  const ids = ordered.map(section => section.id);
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter}
      accessibility={{
        screenReaderInstructions: { draggable: "按空格选中，使用方向键调整顺序，再按空格确认，按 Escape 取消。" },
        announcements: {
          onDragStart: ({ active }) => "已选中" + ordered.find(section => section.id === active.id)?.label,
          onDragOver: ({ over }) => over ? "当前位置，第" + (ids.indexOf(over.id as SectionId) + 1) + "项" : undefined,
          onDragEnd: () => "排序结束", onDragCancel: () => "已取消排序",
        },
      }}
      onDragEnd={({ active, over }) => {
        if (!over || active.id === over.id) return;
        const from = ids.indexOf(active.id as SectionId), to = ids.indexOf(over.id as SectionId);
        if (from >= 0 && to >= 0) saveOrder(arrayMove(ids, from, to));
      }}>
      <SortableContext items={ids} strategy={verticalListSortingStrategy}>
        {ordered.map(section => (
          <SectionItem key={section.id} section={section} selected={current === section.id} expanded={expanded === section.id}
            tab={tab} follow={onFollow} toggle={() => {
              const sameSection = current === section.id;
              if (drawer || (sameSection && (!expanded || expanded === current))) {
                setDisclosure({ section: current, expanded: expanded === section.id ? undefined : section.id });
              } else {
                setDisclosure({ section: current, expanded: section.id });
                navigate(linkTo(section.id, sameSection ? tab : undefined));
              }
            }} />
        ))}
      </SortableContext>
    </DndContext>
  );
}
