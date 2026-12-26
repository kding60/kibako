/** The build puts a picture in the code, as an address. */
declare module "*.svg" {
  const address: string;
  export default address;
}
