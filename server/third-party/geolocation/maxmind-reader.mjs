import {Reader} from 'maxmind';
export function createGeoIpReader(bytes){return new Reader(bytes);}
