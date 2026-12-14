/* CPU projection for MLX affine 4-bit weights. Dequantize a bounded block of rows,
   then use Accelerate for the dense multiply, including prompt prefill. */
#include <Accelerate/Accelerate.h>
#include <arm_neon.h>
#include <dispatch/dispatch.h>
#include <stdint.h>
#include <stdlib.h>

static inline void floats8(uint8x8_t values, float scale, float bias, float *dest) {
    uint16x8_t v = vmovl_u8(values);
    float32x4_t lo = vcvtq_f32_u32(vmovl_u16(vget_low_u16(v)));
    float32x4_t hi = vcvtq_f32_u32(vmovl_u16(vget_high_u16(v)));
    vst1q_f32(dest, vfmaq_n_f32(vdupq_n_f32(bias), lo, scale));
    vst1q_f32(dest + 4, vfmaq_n_f32(vdupq_n_f32(bias), hi, scale));
}

static void unpack(const uint8_t *packed, const __fp16 *scales, const __fp16 *biases,
                   int columns, int group, float *dest) {
    for (int start = 0; start < columns; start += group) {
        float scale = scales[start/group], bias = biases[start/group];
        for (int c = start; c < start+group; c += 32) {
            uint8x16_t pair = vld1q_u8(packed + c/2);
            uint8x16_t low = vandq_u8(pair, vdupq_n_u8(15)), high = vshrq_n_u8(pair, 4);
            uint8x16_t a = vzip1q_u8(low, high), b = vzip2q_u8(low, high);
            floats8(vget_low_u8(a), scale, bias, dest+c);
            floats8(vget_high_u8(a), scale, bias, dest+c+8);
            floats8(vget_low_u8(b), scale, bias, dest+c+16);
            floats8(vget_high_u8(b), scale, bias, dest+c+24);
        }
    }
}

typedef struct {
    const float *input, *input_sums;
    const uint8_t *packed;
    const __fp16 *scales, *biases;
    float *output;
    int columns, rows, group, workers;
} VectorJob;

static inline float32x4_t dot8(float32x4_t total, const float *x, uint8x8_t values) {
    uint16x8_t v = vmovl_u8(values);
    total = vfmaq_f32(total, vld1q_f32(x), vcvtq_f32_u32(vmovl_u16(vget_low_u16(v))));
    return vfmaq_f32(total, vld1q_f32(x+4), vcvtq_f32_u32(vmovl_u16(vget_high_u16(v))));
}

static void vector_rows(void *context, size_t worker) {
    VectorJob *job = context;
    const int groups = job->columns / job->group;
    int first = (int)worker * job->rows / job->workers;
    int last = ((int)worker + 1) * job->rows / job->workers;
    for (int row = first; row < last; row++) {
        const uint8_t *packed = job->packed + (size_t)row*job->columns/2;
        float32x4_t total = vdupq_n_f32(0);
        float offset = 0;
        for (int g = 0; g < groups; g++) {
            float32x4_t a = vdupq_n_f32(0), b = vdupq_n_f32(0);
            for (int c = g*job->group; c < (g+1)*job->group; c+=32) {
                uint8x16_t pair = vld1q_u8(packed+c/2);
                uint8x16_t low = vandq_u8(pair,vdupq_n_u8(15)), high = vshrq_n_u8(pair,4);
                uint8x16_t left = vzip1q_u8(low,high), right = vzip2q_u8(low,high);
                a = dot8(a,job->input+c,vget_low_u8(left));
                b = dot8(b,job->input+c+8,vget_high_u8(left));
                a = dot8(a,job->input+c+16,vget_low_u8(right));
                b = dot8(b,job->input+c+24,vget_high_u8(right));
            }
            size_t i = (size_t)row*groups+g;
            total = vfmaq_n_f32(total,vaddq_f32(a,b),(float)job->scales[i]);
            offset += job->input_sums[g] * (float)job->biases[i];
        }
        job->output[row] = vaddvq_f32(total)+offset;
    }
}

int qwen_project(const float *input, const uint8_t *packed, const __fp16 *scales,
                 const __fp16 *biases, float *output, int tokens, int columns, int rows, int group) {
    if (tokens<1 || columns<1 || rows<1 || group<32 || group%32 || columns%group) return 1;
    if (tokens == 1) {
        // dot(x, scale*q+bias) = scale*dot(x,q) + bias*sum(x), directly on packed weights.
        float *sums = calloc((size_t)(columns/group),sizeof(float));
        if (!sums) return 1;
        for (int c=0;c<columns;c++) sums[c/group]+=input[c];
        VectorJob job = {input,sums,packed,scales,biases,output,columns,rows,group,rows>=256?4:1};
        if (job.workers==1) vector_rows(&job,0);
        else dispatch_apply_f(job.workers,dispatch_get_global_queue(QOS_CLASS_USER_INITIATED,0),&job,vector_rows);
        free(sums);
        return 0;
    }
    const int tile = 80;
    float *block = malloc((size_t)tile * columns * sizeof(float));
    if (!block) return 1;
    for (int at = 0; at < rows; at += tile) {
        int count = rows-at < tile ? rows-at : tile;
        for (int r = 0; r < count; r++) {
            size_t index = (size_t)(r+at)*columns;
            unpack(packed + index/2, scales + index/group, biases + index/group, columns, group, block+(size_t)r*columns);
        }
        cblas_sgemm(CblasRowMajor,CblasNoTrans,CblasTrans,tokens,count,columns,1,input,columns,block,columns,0,output+at,rows);
    }
    free(block);
    return 0;
}
