import React, { useState } from 'react';
import {
  CUT_CRAFT_TEMPLATES,
  TEMPLATE_CATEGORIES,
  type EditingTemplate,
  type TemplateCategory,
} from '../data/templates';

interface TemplatePickerProps {
  activeTemplateId: string;
  onSelectTemplate: (tpl: EditingTemplate) => void;
}

export function TemplatePicker({
  activeTemplateId,
  onSelectTemplate,
}: TemplatePickerProps) {
  const [category, setCategory] = useState<'All' | TemplateCategory>('All');

  const filtered =
    category === 'All'
      ? CUT_CRAFT_TEMPLATES
      : CUT_CRAFT_TEMPLATES.filter((t) => t.category === category);

  return (
    <div className="w-full max-w-[760px] rounded-xl bg-[#19191b] border border-white/[0.08] p-3 space-y-2.5">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <span className="text-xs font-medium text-[#ededed]">
          Templates ({CUT_CRAFT_TEMPLATES.length})
        </span>
        <div className="flex items-center gap-1 overflow-x-auto">
          {(['All', ...TEMPLATE_CATEGORIES] as const).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={`h-6 px-2 rounded-md text-[11px] cursor-pointer transition-colors ${
                category === cat
                  ? 'bg-[#2b2b2f] text-[#ededed]'
                  : 'text-[#85858b] hover:text-[#ededed]'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 max-h-[210px] overflow-y-auto pr-0.5">
        {filtered.map((tpl) => {
          const active = tpl.id === activeTemplateId;
          return (
            <button
              key={tpl.id}
              type="button"
              onClick={() => onSelectTemplate(tpl)}
              className={`text-left p-2 rounded-lg border transition-colors cursor-pointer space-y-1.5 ${
                active
                  ? 'bg-[#232325] border-amber-500/70'
                  : 'bg-[#141415] border-white/[0.07] hover:border-white/[0.18]'
              }`}
            >
              {/* Mini Palette Swatch Preview */}
              <div className="h-7 rounded-md overflow-hidden flex border border-white/[0.08]">
                <div
                  className="flex-1"
                  style={{ backgroundColor: tpl.backgroundDark }}
                />
                <div
                  className="flex-1"
                  style={{ backgroundColor: tpl.backgroundLight }}
                />
                <div
                  className="w-4"
                  style={{ backgroundColor: tpl.accent }}
                />
              </div>
              <div className="min-w-0">
                <div className="text-[11px] font-medium text-[#ededed] truncate">
                  {tpl.name}
                </div>
                <div className="text-[10px] text-[#85858b] truncate">
                  {tpl.category} · {tpl.defaultAspect}
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
