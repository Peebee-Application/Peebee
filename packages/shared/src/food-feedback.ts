export type FoodItemInsight={averageRating:number|null;ratingCount:number;orderCount:number;recommendCount:number};
export type FoodRestaurantTrust={averageMenuRating:number|null;menuReviewCount:number;menuReviewsAvailable:boolean;completedOrderCount:number};
export type FoodItemReview={id:string;rating:number;comment:string|null;recommended:boolean;authorName:string;createdAt:string};
/** Likes and recommends: any signed-in customer, no purchase needed. */
export type FoodItemReactionKind="like"|"recommend";
export type FoodItemReactions={like:boolean;recommend:boolean};
export type FoodItemReactionState={likeCount:number;recommendCount:number;myReactions:FoodItemReactions};
export type FoodItemFeedback=FoodItemInsight&FoodItemReactionState&{
 available:boolean;
 reviews:FoodItemReview[];
 myReview:FoodItemReview|null;
 eligibleOrderId:string|null;
 /** True once this customer has a delivered order containing the dish: only then can they post a review. */
 canReview:boolean;
};
