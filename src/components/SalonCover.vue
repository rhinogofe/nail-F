<script setup>
import { ref } from 'vue'
import lacquer from '../assets/lacquer.webp'

defineProps({ src: String, alt: String })
const failed = ref('')
</script>

<template>
  <img
    v-if="src && src !== failed"
    :src="src"
    :alt="alt"
    decoding="async"
    @error="failed = src"
  />
  <img v-else :src="lacquer" alt="" decoding="async" />
</template>
