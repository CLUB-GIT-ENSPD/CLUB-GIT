import React from 'react';

interface BrandLogoProps {
  className: string;
  alt?: string;
}

export const BrandLogo: React.FC<BrandLogoProps> = ({
  className,
  alt = 'Logo du Club GIT',
}) => (
  <>
    <img
      src="/logo_couleur.png"
      alt={alt}
      className={`${className} dark:hidden`}
    />
    <img
      src="/logo_blanc.png"
      alt={alt}
      className={`${className} hidden dark:block`}
    />
  </>
);
