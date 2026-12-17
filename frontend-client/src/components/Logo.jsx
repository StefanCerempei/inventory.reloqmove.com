import React from 'react';
import wordmark from '../assets/brand/logo-wordmark-on-dark.svg';
import full from '../assets/brand/logo-full-on-dark.svg';

/** Logo-ul RELOQ pe fundal închis. variant: 'wordmark' | 'full' (cu „MOVING SERVICES”). */
const Logo = ({ variant = 'wordmark', height = 24 }) => (
    <img src={variant === 'full' ? full : wordmark} alt={variant === 'full' ? 'RELOQ Moving Services' : 'RELOQ'} style={{ height, display: 'block' }} draggable="false" />
);

export default Logo;
