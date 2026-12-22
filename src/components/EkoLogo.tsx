import React from 'react';

interface EkoLogoProps {
  className?: string;
  variant?: 'admin' | 'public';
}

export const EkoLogo: React.FC<EkoLogoProps> = ({
  className = 'w-10 h-10',
  variant = 'admin',
}) => {
  const isPublic = variant === 'public';
  return (
    <div
      className={
        isPublic
          ? `${className} rounded-xl border border-[#DFC7BF] dark:border-[#4A3631] bg-gradient-to-br from-[#FFFDFB] via-[#FAF1EC] to-[#F3E2DB] dark:from-[#2A201D] dark:via-[#221A18] dark:to-[#1B1513] flex items-center justify-center shrink-0 shadow-[0_2px_8px_rgba(158,42,74,0.12)] dark:shadow-[0_2px_8px_rgba(0,0,0,0.35)]`
          : `${className} rounded-xl bg-surface-card border border-outline flex items-center justify-center shrink-0 shadow-[0_1px_2px_rgba(44,34,30,0.05)]`
      }
      aria-hidden="true"
    >
      <svg viewBox="0 0 40 40" className="w-7 h-7" fill="none" xmlns="http://www.w3.org/2000/svg">
        {/* Stylized rose petals + slender nail silhouette matching EkoNails brand emblem */}
        <path
          d="M19.8 31.5C14.5 29.2 11 24.4 11.4 18.6C11.7 14.3 14.3 10.6 17.5 9.2C16.2 13.4 16.4 18.2 18.5 22.8"
          stroke="currentColor"
          className={isPublic ? 'text-[#7C213B] dark:text-[#E598AC]' : 'text-primary-deep'}
          strokeWidth="1.5"
          strokeLinecap="round"
        />
        <path
          d="M20.2 31.5C25.5 29.2 29 24.4 28.6 18.6C28.3 14.3 25.7 10.6 22.5 9.2"
          stroke="currentColor"
          className={isPublic ? 'text-[#B8566D] dark:text-[#D68A77]' : 'text-primary'}
          strokeWidth="1.5"
          strokeLinecap="round"
        />
        {/* Almond manicured nail */}
        <path
          d="M20 7.5C22.4 9.5 23.6 13.6 23.2 18.8C22.9 22.3 21.7 25.1 20 26.8C18.3 25.1 17.1 22.3 16.8 18.8C16.4 13.6 17.6 9.5 20 7.5Z"
          fill="currentColor"
          className={isPublic ? 'text-[#F7E1E6] dark:text-[#3D232B]' : 'text-primary-container'}
          stroke="currentColor"
          strokeWidth="1.4"
        />
        <path
          d="M20 7.5C22.4 9.5 23.6 13.6 23.2 18.8C22.9 22.3 21.7 25.1 20 26.8C18.3 25.1 17.1 22.3 16.8 18.8C16.4 13.6 17.6 9.5 20 7.5Z"
          stroke="currentColor"
          className={isPublic ? 'text-[#9E2A4A] dark:text-[#F4B6C9]' : 'text-primary-deep'}
          strokeWidth="1.4"
        />
        {/* Subtle French tip highlight */}
        <path
          d="M17.8 12.2C18.5 11.5 19.2 11.2 20 11.2C20.8 11.2 21.5 11.5 22.2 12.2"
          stroke="currentColor"
          className={isPublic ? 'text-[#9E2A4A] dark:text-[#F4B6C9]' : 'text-primary-deep'}
          strokeWidth="1.2"
          strokeLinecap="round"
        />
        {/* Stem accent */}
        <path
          d="M20 26.8V33"
          stroke="currentColor"
          className={isPublic ? 'text-[#7C213B] dark:text-[#E598AC]' : 'text-primary-deep'}
          strokeWidth="1.4"
          strokeLinecap="round"
        />
      </svg>
    </div>
  );
};
