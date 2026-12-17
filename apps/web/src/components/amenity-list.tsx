import { Check } from 'lucide-react';
import { amenityGroups, amenityIconFor, amenityValues } from '@/lib/amenities';

type AmenityEntry = {
  value: string;
  label: string;
  description?: string;
  group: string;
  icon: (typeof amenityGroups)[number]['icon'];
  unavailable?: boolean;
  selected: boolean;
};

export function AmenityList({ amenities, limit, showAllOptions = false }: { amenities: string[]; limit?: number; showAllOptions?: boolean }) {
  const entries: AmenityEntry[] = amenityGroups.flatMap((group) => group.items
    .filter((item) => showAllOptions || amenities.includes(item.value))
    .map((item) => ({
      ...item,
      group: group.name,
      icon: group.icon,
      unavailable: group.name === 'Not included',
      selected: amenities.includes(item.value),
    })));
  entries.push(...amenities
    .filter((value) => !amenityValues.has(value))
    .map((value) => ({ value, label: value, group: 'Other features', icon: Check, selected: true }))
  );
  const visible = limit === undefined ? entries : entries.slice(0, limit);
  if (limit !== undefined && !showAllOptions) {
    return <div className="amenity-list amenity-list-preview">
      <div className="amenity-list-items">
        {visible.map((item) => {
          const ItemIcon = amenityIconFor(item.value);
          return <div className="amenity-list-item" key={item.value}>
            <ItemIcon size={25} strokeWidth={1.7} aria-hidden="true" />
            <span><strong>{item.label}</strong>{item.description && <small>{item.description}</small>}</span>
          </div>;
        })}
      </div>
    </div>;
  }
  const grouped = new Map<string, AmenityEntry[]>();
  for (const entry of visible) grouped.set(entry.group, [...(grouped.get(entry.group) || []), entry]);

  return <div className="amenity-list">
    {[...grouped.entries()].map(([name, items]) => {
      return <section className="amenity-list-group" key={name}>
        <h2>{name}</h2>
        <div className="amenity-list-items">
          {items.map((item) => {
            const ItemIcon = amenityIconFor(item.value);
            const notListed = showAllOptions && !item.selected && !item.unavailable;
            return <div className={`amenity-list-item${item.unavailable ? ' unavailable' : ''}${notListed ? ' not-listed' : ''}`} key={item.value}>
              <ItemIcon size={20} aria-hidden="true" />
              <span><strong>{item.label}</strong>{item.description && <small>{item.description}</small>}{item.unavailable ? <small>Unavailable</small> : notListed ? <small>Not listed by host</small> : null}</span>
            </div>;
          })}
        </div>
      </section>;
    })}
  </div>;
}
