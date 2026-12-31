# The app draws its own clock-time field

`<input type="time">` and `datetime-local` take 12- or 24-hour from the device's
locale, and Chrome's list wraps from 59 back to 00. No attribute changes either,
and the owner wants 24-hour with 00 first and no wrap.

So `TimeInput` is a text field with two plain lists. The date stays the native
`<input type="date">`, which has neither problem. Rejected: a date-time library,
a dependency for two lists.
