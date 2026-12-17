/* generated using openapi-typescript-codegen -- do not edit */
/* istanbul ignore file */
/* tslint:disable */
/* eslint-disable */
import type { CancelablePromise } from '../core/CancelablePromise';
import { OpenAPI } from '../core/OpenAPI';
import { request as __request } from '../core/request';
export class SubscriptionService {
    /**
     * 获取客户 Clash 订阅（出海）
     * 根据订阅 token 返回 Clash/Mihomo YAML 格式配置 (text/plain)。
     * 只包含 exit_direction=overseas 的出海节点，CN 直连、其余走代理。
     * @returns string Clash subscription
     * @throws ApiError
     */
    public static customerSubscriptionClash({
        token,
    }: {
        /**
         * 订阅 token
         */
        token: string,
    }): CancelablePromise<string> {
        return __request(OpenAPI, {
            method: 'GET',
            url: '/c/{token}',
            path: {
                'token': token,
            },
            errors: {
                404: `Not Found`,
            },
        });
    }
    /**
     * 获取客户 Clash 订阅（回国）
     * 根据订阅 token 返回 Clash/Mihomo YAML 格式配置 (text/plain)。
     * 只包含 exit_direction=domestic 的回国节点，CN 走代理、其余直连。
     * @returns string Clash subscription
     * @throws ApiError
     */
    public static customerSubscriptionDomesticClash({
        token,
    }: {
        /**
         * 订阅 token
         */
        token: string,
    }): CancelablePromise<string> {
        return __request(OpenAPI, {
            method: 'GET',
            url: '/c/{token}/domestic',
            path: {
                'token': token,
            },
            errors: {
                404: `Not Found`,
            },
        });
    }
    /**
     * 获取客户 VLESS 订阅（回国）
     * 根据订阅 token 返回 base64 编码的回国 VLESS 订阅链接 (text/plain)
     * @returns string VLESS subscription
     * @throws ApiError
     */
    public static customerSubscriptionDomesticVless({
        token,
    }: {
        /**
         * 订阅 token
         */
        token: string,
    }): CancelablePromise<string> {
        return __request(OpenAPI, {
            method: 'GET',
            url: '/c/{token}/domestic/vless',
            path: {
                'token': token,
            },
            errors: {
                404: `Not Found`,
            },
        });
    }
    /**
     * 获取客户 VLESS 订阅（出海）
     * 根据订阅 token 返回 base64 编码的出海 VLESS 订阅链接 (text/plain)
     * @returns string VLESS subscription
     * @throws ApiError
     */
    public static customerSubscriptionVless({
        token,
    }: {
        /**
         * 订阅 token
         */
        token: string,
    }): CancelablePromise<string> {
        return __request(OpenAPI, {
            method: 'GET',
            url: '/c/{token}/vless',
            path: {
                'token': token,
            },
            errors: {
                404: `Not Found`,
            },
        });
    }
    /**
     * 获取自有设备免费 Clash 订阅
     * 仅当前有效归属的单台设备；按设备出口方向分流，不依赖付费套餐。出口关闭时返回无凭据直连配置。
     * @returns string Clash subscription
     * @throws ApiError
     */
    public static ownerSubscriptionClash({
        token,
    }: {
        /**
         * 设备私密 token
         */
        token: string,
    }): CancelablePromise<string> {
        return __request(OpenAPI, {
            method: 'GET',
            url: '/d/{token}',
            path: {
                'token': token,
            },
            errors: {
                404: `Not Found`,
            },
        });
    }
    /**
     * 获取自有设备免费 VLESS 订阅
     * 返回单台自有设备的 base64 VLESS 链接；出口关闭时仅返回无凭据说明。
     * @returns string VLESS subscription
     * @throws ApiError
     */
    public static ownerSubscriptionVless({
        token,
    }: {
        /**
         * 设备私密 token
         */
        token: string,
    }): CancelablePromise<string> {
        return __request(OpenAPI, {
            method: 'GET',
            url: '/d/{token}/vless',
            path: {
                'token': token,
            },
            errors: {
                404: `Not Found`,
            },
        });
    }
    /**
     * 获取线路 Clash 订阅
     * 返回 Clash/Mihomo YAML 格式订阅配置
     * @returns string Clash subscription
     * @throws ApiError
     */
    public static publicLineClash({
        token,
        subscription,
    }: {
        /**
         * 线路 token
         */
        token: string,
        /**
         * 客户订阅 Token（额度和有效期校验）
         */
        subscription: string,
    }): CancelablePromise<string> {
        return __request(OpenAPI, {
            method: 'GET',
            url: '/l/{token}',
            path: {
                'token': token,
            },
            query: {
                'subscription': subscription,
            },
            errors: {
                404: `Not Found`,
            },
        });
    }
    /**
     * 获取线路 VLESS 订阅
     * 返回 base64 编码的 VLESS 订阅链接
     * @returns string VLESS subscription
     * @throws ApiError
     */
    public static publicLineVless({
        token,
        subscription,
    }: {
        /**
         * 线路 token
         */
        token: string,
        /**
         * 客户订阅 Token（额度和有效期校验）
         */
        subscription: string,
    }): CancelablePromise<string> {
        return __request(OpenAPI, {
            method: 'GET',
            url: '/l/{token}/vless',
            path: {
                'token': token,
            },
            query: {
                'subscription': subscription,
            },
            errors: {
                404: `Not Found`,
            },
        });
    }
    /**
     * 获取管理员中转订阅
     * 使用管理员中转订阅 token 导出启用中的中转节点；格式协商与分组订阅一致。
     * @returns string Clash YAML or Base64 VLESS subscription
     * @throws ApiError
     */
    public static publicRelaySubscription({
        token,
        format,
    }: {
        /**
         * 中转订阅 Token
         */
        token: string,
        /**
         * 显式格式（优先于 User-Agent）；省略时自动识别，默认 clash
         */
        format?: 'clash' | 'vless',
    }): CancelablePromise<string> {
        return __request(OpenAPI, {
            method: 'GET',
            url: '/r/{token}',
            path: {
                'token': token,
            },
            query: {
                'format': format,
            },
            errors: {
                400: `Bad Request`,
                404: `Not Found`,
                500: `Internal Server Error`,
            },
        });
    }
    /**
     * 获取订阅分组配置（自动识别格式）
     * 分组 Token 独立授权管理员导出；提供 subscription 时按客户套餐、额度和有效期过滤。
     * format 显式指定优先，否则 v2rayN/v2rayNG UA 返回 Base64 VLESS 链接列表，其余（含浏览器和空 UA）默认返回 Clash/Mihomo YAML。
     * @returns string Clash YAML or Base64 VLESS subscription
     * @throws ApiError
     */
    public static publicGroupSubscription({
        token,
        subscription,
        format,
        direction,
    }: {
        /**
         * 订阅组 Token
         */
        token: string,
        /**
         * 客户订阅 Token（提供时校验套餐、额度和有效期）
         */
        subscription?: string,
        /**
         * 显式格式（优先于 User-Agent）；省略时自动识别，默认 clash
         */
        format?: 'clash' | 'vless',
        /**
         * 出口方向，默认 overseas
         */
        direction?: 'overseas' | 'domestic',
    }): CancelablePromise<string> {
        return __request(OpenAPI, {
            method: 'GET',
            url: '/s/{token}',
            path: {
                'token': token,
            },
            query: {
                'subscription': subscription,
                'format': format,
                'direction': direction,
            },
            errors: {
                400: `Bad Request`,
                401: `Unauthorized`,
                404: `Not Found`,
                500: `Internal Server Error`,
            },
        });
    }
    /**
     * 获取 VLESS 订阅
     * 返回 base64 编码的 VLESS 订阅链接
     * 管理导出可用 ?token=<ADMIN_API_SECRET|API_SECRET|分组 token>；分组 token 只导出该分组且不计客户额度。
     * @returns string VLESS subscription
     * @throws ApiError
     */
    public static subscriptionVless({
        subscription,
    }: {
        /**
         * 客户订阅 Token（额度和有效期校验）
         */
        subscription: string,
    }): CancelablePromise<string> {
        return __request(OpenAPI, {
            method: 'GET',
            url: '/subscription',
            query: {
                'subscription': subscription,
            },
            errors: {
                500: `Internal Server Error`,
            },
        });
    }
    /**
     * 获取 Clash 订阅
     * 返回 Clash/Mihomo YAML 格式订阅配置
     * 管理导出可用 ?token=<ADMIN_API_SECRET|API_SECRET|分组 token>；分组 token 只导出该分组且不计客户额度。
     * @returns string Clash subscription
     * @throws ApiError
     */
    public static subscriptionClash({
        subscription,
    }: {
        /**
         * 客户订阅 Token（额度和有效期校验）
         */
        subscription: string,
    }): CancelablePromise<string> {
        return __request(OpenAPI, {
            method: 'GET',
            url: '/subscription/clash',
            query: {
                'subscription': subscription,
            },
            errors: {
                500: `Internal Server Error`,
            },
        });
    }
}
