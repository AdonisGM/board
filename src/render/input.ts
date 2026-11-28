// Wheel and pinch input that reaches the board from outside its own DOM: from
// embedded pages, whose frames receive events the board never sees.
export type WheelInput = {
  deltaX: number
  deltaY: number
  deltaMode: number
  ctrlKey: boolean
  metaKey: boolean
  clientX: number
  clientY: number
  wheelDeltaY?: number
}

export type GesturePhase = 'start' | 'change' | 'end'

export const boardInput = {
  wheel: (_input: WheelInput): void => {},
  gesture: (_phase: GesturePhase, _scale: number, _x: number, _y: number): void => {},
}
