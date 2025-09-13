import * as THREE from 'three';
import { composer, camera, collidableObjects } from './sceneSetup.js';
import { controls, movementState } from './controls.js';
import { sword, handOffset, swordGlowEffects, swingState } from './sword.js';

// Animation clock
const clock = new THREE.Clock();

export function setupAnimationLoop() {
    animate();
}

// Animation loop
function animate() {
    requestAnimationFrame(animate);
    
    const delta = clock.getDelta();
    
    // Movement code
    updateMovement(delta);
    
    // Handle sword animation
    updateSwordAnimation(delta);
    
    // Check for sword collisions against the environment
    checkSwordCollisions();

    // Use composer instead of renderer
    composer.render();
}

function updateMovement(delta) {
    movementState.velocity.x -= movementState.velocity.x * 10.0 * delta;
    movementState.velocity.z -= movementState.velocity.z * 10.0 * delta;
    
    movementState.direction.z = Number(movementState.moveForward) - Number(movementState.moveBackward);
    movementState.direction.x = Number(movementState.moveRight) - Number(movementState.moveLeft);
    movementState.direction.normalize();
    
    if (movementState.moveForward || movementState.moveBackward) 
        movementState.velocity.z -= movementState.direction.z * 20.0 * delta;
    if (movementState.moveLeft || movementState.moveRight) 
        movementState.velocity.x -= movementState.direction.x * 20.0 * delta;
    
    controls.moveRight(-movementState.velocity.x * delta);
    controls.moveForward(-movementState.velocity.z * delta);
}

function updateSwordAnimation(delta) {
    if (!sword) return;
    
    if (swingState.isSwinging) {
        // Update swing progress
        swingState.swingProgress += delta * swingState.swingDirection / swingState.swingDuration;
        
        if (swingState.swingDirection === 1 && swingState.swingProgress >= 1) {
            // Switch to return swing
            swingState.swingProgress = 1;
            swingState.swingDirection = -1;
        } else if (swingState.swingDirection === -1 && swingState.swingProgress <= 0) {
            // End swing animation
            swingState.swingProgress = 0;
            swingState.isSwinging = false;
            
            // Disable sword glow effects
            swordGlowEffects.children.forEach(light => {
                light.visible = false;
            });
            
            // Disable emissive effect when not swinging
            if (sword.material) {
                sword.material.emissiveIntensity = 0;
            }
        }
        
        // Calculate swing animation
        // Base rotation values - updated with corrected leftward tilt
        const baseRotZ = -Math.PI / 8 - Math.PI / 6; // Corrected 30 degrees left tilt
        const baseRotX = Math.PI / 6 + Math.PI;
        const baseRotY = Math.PI / 2; // Reverted to original Y rotation
        
        // Swing animation curve (ease in-out)
        const curve = swingState.swingDirection === 1 ? 
            easeInOutQuad(swingState.swingProgress) : 
            1 - easeInOutQuad(1 - swingState.swingProgress);
        
        // Apply swing animation 
        sword.rotation.z = baseRotZ - curve * 1.5; 
        sword.rotation.x = baseRotX + curve * 1.0; 
        sword.rotation.y = baseRotY;
        
        // Animate glow intensity based on swing
        if (sword.material) {
            sword.material.emissiveIntensity = 0.8 + curve * 0.7;
        }
        
        // Animate lights during swing
        if (swordGlowEffects && swordGlowEffects.children.length > 0) {
            for (let i = 0; i < swordGlowEffects.children.length; i++) {
                const glowEffect = swordGlowEffects.children[i];
                if (glowEffect.type === 'PointLight') {
                    // Stronger light during the peak of the swing
                    glowEffect.intensity = 1.5 + curve * 1.5;
                }
            }
        }
    } else {
        // Idle sword animation - fixed rotation
        sword.rotation.y = Math.PI / 2; // Reverted to original rotation
        sword.rotation.z = -Math.PI / 8 - Math.PI / 6 + Math.sin(clock.elapsedTime * 2) * 0.05; // Corrected Z rotation with 30 degrees left tilt
        sword.rotation.x = Math.PI / 6 + Math.PI + Math.sin(clock.elapsedTime * 1.5) * 0.03;
        
        // Ensure emissive effect is off during idle
        if (sword && sword.material) {
            sword.material.emissiveIntensity = 0;
        }
    }
}

function checkSwordCollisions() {
    if (!sword || !sword.userData.collisionLine || !collidableObjects) {
        return;
    }

    // The sword's world matrix must be up-to-date for correct collision checks.
    sword.updateMatrixWorld();

    const worldCollisionLine = sword.userData.collisionLine.clone();
    worldCollisionLine.applyMatrix4(sword.matrixWorld);

    // Check several points along the blade for collision
    const checkPoints = 6; // Check 7 points including start and end
    for (let i = 0; i <= checkPoints; i++) {
        const t = i / checkPoints;
        const pointOnBlade = new THREE.Vector3();
        worldCollisionLine.at(t, pointOnBlade);

        for (const object of collidableObjects) {
            // Ensure the object has a bounding box and is visible
            if (object.userData.bbox && object.visible) {
                const bbox = object.userData.bbox;

                if (bbox.containsPoint(pointOnBlade)) {
                    // Collision detected! Calculate a push-back vector (Minimum Translation Vector).
                    const penetrationDepths = [
                        bbox.max.x - pointOnBlade.x, // +X face
                        pointOnBlade.x - bbox.min.x, // -X face
                        bbox.max.y - pointOnBlade.y, // +Y face
                        pointOnBlade.y - bbox.min.y, // -Y face
                        bbox.max.z - pointOnBlade.z, // +Z face
                        pointOnBlade.z - bbox.min.z  // -Z face
                    ];

                    let minPenetration = Infinity;
                    let axisIndex = -1;

                    for(let j = 0; j < penetrationDepths.length; j++) {
                        if (penetrationDepths[j] < minPenetration) {
                            minPenetration = penetrationDepths[j];
                            axisIndex = j;
                        }
                    }

                    const mtv = new THREE.Vector3();
                    const epsilon = 0.01; // A small value to ensure the point is pushed out of the box

                    switch(axisIndex) {
                        case 0: mtv.set(minPenetration + epsilon, 0, 0); break;
                        case 1: mtv.set(-(minPenetration + epsilon), 0, 0); break;
                        case 2: mtv.set(0, minPenetration + epsilon, 0); break;
                        case 3: mtv.set(0, -(minPenetration + epsilon), 0); break;
                        case 4: mtv.set(0, 0, minPenetration + epsilon); break;
                        case 5: mtv.set(0, 0, -(minPenetration + epsilon)); break;
                    }
                    
                    // The MTV is in world space. We need to convert it to the camera's local space
                    // before applying it to handOffset, which is a child of the camera.
                    const localMtv = mtv.clone().applyQuaternion(camera.quaternion.clone().invert());
                    handOffset.position.add(localMtv);

                    // Exit after resolving one collision to prevent jittering from multiple resolutions in one frame.
                    return;
                }
            }
        }
    }
}

// Easing function for smooth animation
export function easeInOutQuad(t) {
    return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
}