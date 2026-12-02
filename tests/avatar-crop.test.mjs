import assert from 'node:assert/strict';
import { test } from 'node:test';
import { centeredCrop, constrainCrop, dragCrop, frameCrop } from '../src/features/avatars/crop-geometry.ts';

test('initial preview is square, centered and always clamped to image pixels', () => {
  assert.deepEqual(frameCrop({width:301,height:160},centeredCrop), {originX:71,originY:0,width:160,height:160});
  assert.deepEqual(frameCrop({width:101,height:200},{x:-1,y:2,zoom:4}), {originX:0,originY:175,width:25,height:25});
  assert.deepEqual(frameCrop({width:1,height:1},{x:0.5,y:0.5,zoom:4}), {originX:0,originY:0,width:1,height:1});
});
test('a drag and zoom address the same image region regardless of viewport size', () => {
  const shape = {width:300,height:160};
  const zoomed = constrainCrop(shape,{...centeredCrop,zoom:2});
  const moved = dragCrop(shape,zoomed,200,-200,0);
  assert.deepEqual(frameCrop(shape,moved),{originX:190,originY:40,width:80,height:80});
  assert.deepEqual(dragCrop(shape,zoomed,400,-400,0),moved);
  assert.deepEqual(frameCrop(shape,dragCrop(shape,zoomed,200,-2000,2000)),{originX:220,originY:0,width:80,height:80});
});
