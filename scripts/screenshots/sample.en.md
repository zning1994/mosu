# Tides at the lighthouse

At half past five, **the first light cleared the breakwater**. As the tide slipped down the steps, a strip of sand covered in shells appeared below the lighthouse.

## Field notes

| Time  | Tide | Along the shore |
| ----- | ---- | --------------- |
| 05:30 | 2.4 m | Fishing boats dock. The steps are underwater. |
| 07:00 | 1.8 m | An egret lands on the rocks. |
| 08:30 | 1.2 m | We walk behind the lighthouse. |

- [x] Mark all three camera positions
- [x] Sort the photos of the lighthouse and the rocks
- [ ] Return tomorrow as the tide comes in

How far did the tide fall each hour on average?

$$
v = \frac{2.4 - 1.2}{3} = 0.4\,\text{m/h}
$$

## Working with the data

Divide the drop in water level by the time between readings.

```ts
function ebbRate(start: number, end: number, hours: number) {
  return (start - end) / hours
}

const rate = ebbRate(2.4, 1.2, 3)
```

```mermaid
graph LR
  A[Read tide gauge] --> B[Calculate drop]
  B --> C[Check photos]
  C --> D[Plot tides]
```
