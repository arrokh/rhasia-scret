export type DeviceShowcaseController = Readonly<{
  setProgress: (nextProgress: number) => void;
  cleanup: () => void;
}>;

export type PhoneSceneController = Readonly<{
  render: () => void;
  cleanup: () => void;
}>;
