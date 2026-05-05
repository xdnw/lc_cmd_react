import React, { Suspense, memo, lazy } from "react";
import type { LucideProps } from "lucide-react";
import {
  LAZY_ICON_IMPORTERS,
  LAZY_ICON_NAMES,
  normalizeLazyIconName,
  type LazyIconName,
  type NormalizedLazyIconName,
} from "./IconManifest";

function buildIconComponents(): Record<NormalizedLazyIconName, React.LazyExoticComponent<React.ComponentType<LucideProps>>> {
  const components = {} as Record<NormalizedLazyIconName, React.LazyExoticComponent<React.ComponentType<LucideProps>>>;

  for (const [name, importer] of Object.entries(LAZY_ICON_IMPORTERS) as [LazyIconName, (typeof LAZY_ICON_IMPORTERS)[LazyIconName]][]) {
    components[normalizeLazyIconName(name)] = lazy(importer);
  }

  return components;
}

const IconComponents = buildIconComponents();

type LazyIconProps = {
  name: LazyIconName;
  size?: number;
  fallback?: React.ReactNode;
  className?: string;
  onClick?: (event: React.MouseEvent<SVGElement>) => void;
};

export const IconPlaceholder = (
  <svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="12" cy="12" r="9" />
    <path d="M12 8v5" />
    <path d="M12 16h.01" />
  </svg>
);
const IconPlaceholderSized = ({ size = 22, className }: { size?: number; className?: string }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="9" />
    <path d="M12 8v5" />
    <path d="M12 16h.01" />
  </svg>
);

const LazyIcon: React.FC<LazyIconProps & React.HTMLAttributes<SVGElement>> = memo(
  ({ name, size = 22, className, fallback = <IconPlaceholderSized size={size} className={className} />, onClick, ...rest }) => {
    const iconName = normalizeLazyIconName(name);
    const IconComponent = IconComponents[iconName];

    if (!IconComponent) {
      if (process.env.NODE_ENV === 'development') {
        console.warn(`Icon "${iconName}" not found in IconComponents. Add it to the list.`);
      }
      return fallback;
    }

    return (
      <Suspense fallback={fallback}>
        <IconComponent
          size={size}
          className={className}
          onClick={onClick}
          {...rest} // Forward all remaining props including data attributes
        />
      </Suspense>
    );
  }
);

export default LazyIcon;