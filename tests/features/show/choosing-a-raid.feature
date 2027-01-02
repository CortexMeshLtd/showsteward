Feature: Finding a channel to raid

  @screen @show/raid-drawer-head
  Scenario: The raid drawer says who is live, and why each suits me
    Given I am live
    And 128 people are watching
    And my stream on Twitch has:
      | what     | is         |
      | Category | Minecraft  |
      | Language | English    |
      | Tags     | Cozy, Chat |
    And these channels are live:
      | channel         | category  | tags       | viewers | I follow | label                              |
      | BlockByBlockBea | Minecraft | Cozy, Chat | 84      | yes      | Significant profanity or vulgarity |
      | Birch           | Minecraft |            | 211     | yes      |                                    |
      | Hazel           | Minecraft |            | 300     | yes      |                                    |
      | Rowan           | Art       |            | 900     | yes      |                                    |
      | Willow          | Minecraft |            | 110     | no       |                                    |
    When I open the dashboard
    Then "Raid" is right of "Chatters"
    And "Raid" is left of "Chat modes"
    When I press "Raid"
    Then the page says:
      | words                                |
      | You have 128 viewers · Minecraft     |
      | Following · 4 live                   |
      | Similar streams · Minecraft, English |
      | tags: Cozy, Chat                     |
    And I can press:
      | button  |
      | Refresh |
      | Close   |
    And these say:
      | what            | says          |
      | BlockByBlockBea | Same game     |
      | BlockByBlockBea | 2 shared tags |
      | BlockByBlockBea | Mature        |
    When I point at "Mature"
    Then the page says "Twitch's content labels: Significant profanity or vulgarity"

  @core @63/following-and-similar
  Scenario: The channels come in the order that suits a raid
    Given I am live
    And 128 people are watching
    And my stream on Twitch has:
      | what     | is        |
      | Category | Minecraft |
      | Language | English   |
      | Tags     | Cozy      |
    And these channels are live:
      | channel | category  | tags | viewers | I follow |
      | Birch   | Minecraft |      | 211     | yes      |
      | Alder   | Minecraft | Cozy | 84      | yes      |
      | Rowan   | Art       |      | 900     | yes      |
      | Hazel   | Minecraft |      | 300     | yes      |
      | Willow  | Minecraft |      | 9000    | no       |
      | Aspen   | Minecraft |      | 110     | no       |
      | Maple   | Minecraft |      | 4       | no       |
    When I look for a channel to raid
    Then the list "Following" has:
      | channel |
      | Alder   |
      | Hazel   |
      | Birch   |
      | Rowan   |
    And the list "Similar streams" has:
      | channel |
      | Aspen   |
      | Maple   |
      | Willow  |

  @screen @63/filter-as-you-type
  Scenario Outline: The box finds a channel by its name, title, category or tags
    Given these channels are live:
      | channel         | category  | title           | tags | I follow |
      | BlockByBlockBea | Minecraft | Lighthouse day  | Cozy | yes      |
      | Rowan           | Art       | Watercolour day |      | yes      |
    When I press "Raid"
    And I type "<typed>" in "Filter the lists, or search all of Twitch"
    Then the list "Following" has:
      | channel         |
      | BlockByBlockBea |

    Examples:
      | typed      |
      | blockby    |
      | lighthouse |
      | minecraft  |
      | cozy       |
      | cozy day   |

  @screen @show/search-results-marked
  Scenario: From a box that finds nothing to a search of all of Twitch
    Given these channels are live:
      | channel   | category  | tags | viewers | I follow |
      | Rowan     | Minecraft | Cozy | 900     | yes      |
      | blockbea  | Minecraft |      | 84      | no       |
      | blockbeat | Minecraft |      | 211     | no       |
    When I press "Raid"
    And I type "cozy chess" in "Filter the lists, or search all of Twitch"
    Then the page says 'Nothing here matches "cozy chess". Search Twitch to look further.'
    When I type "" in "Filter the lists, or search all of Twitch"
    Then the list "Following" has:
      | channel |
      | Rowan   |
    When I choose "Search results"
    Then I can't press "Search Twitch"
    When I type "@BlockBea" in "Filter the lists, or search all of Twitch"
    And I press "Search Twitch"
    Then the list 'Search results for "BlockBea"' has:
      | channel   | mark        |
      | blockbea  | Exact match |
      | blockbeat |             |
    And the page says "Only live channels are shown. 2 results."

  @core @63/search-twitch
  Scenario: Search Twitch puts the exact name first, and leaves out who isn't live
    Given these channels are live:
      | channel   | viewers |
      | blockbea  | 84      |
      | blockbeat | 211     |
    And "blockbea2" is a channel that isn't live
    When I search Twitch for "@BlockBea"
    Then the list "Search results" has:
      | channel   | mark        |
      | blockbea  | Exact match |
      | blockbeat |             |

  @core @63/favourites-kept
  Scenario: A favourite is kept and shows while it is live, and 50 is the most
    Given I have 49 favourites, none of them live
    When I make "BlockByBlockBea" a favourite
    And ShowSteward restarts
    And these channels are live:
      | channel         | category  |
      | BlockByBlockBea | Minecraft |
    Then the list "Favourites" has:
      | channel         |
      | BlockByBlockBea |
    When I make "Rowan" a favourite
    Then I am told "You have 50 favourites, as many as ShowSteward keeps. Take the star off one first."

  @screen @show/no-favourite-is-live
  Scenario: When none of my favourites is live, the page says so
    Given I have 49 favourites, none of them live
    When I press "Raid"
    And I choose "Favourites"
    Then the page says "None of your 49 favourites are live right now."

  @screen @63/raids-sent-kept
  Scenario: Raids you sent, one row a channel, and the star makes a favourite
    Given it is "Friday 20:00"
    And I sent these raids:
      | channel         | when             | category  | how it ended                  |
      | BlockByBlockBea | Thursday 22:41   | Minecraft | 128 viewers                   |
      | Rookwood        | Wednesday 22:00  | Minecraft | cancelled                     |
      | Willow          | Tuesday 22:00    | Art       | no word from Twitch           |
      | BlockByBlockBea | Monday 22:00     | Minecraft | 100 viewers                   |
      | BlockByBlockBea | Sunday 22:00     | Minecraft | 90 viewers                    |
    And these channels are live:
      | channel         | category  | I follow |
      | BlockByBlockBea | Minecraft | yes      |
    When I press "Raid"
    And I choose "Raids you sent"
    Then the list "Raids you sent" has:
      | channel         | how it went                                        | times          | live     | button |
      | BlockByBlockBea | Last night, 22:41 · Minecraft · 128 viewers sent    | Raided 3 times | Live now | Raid   |
      | Rookwood        | Cancelled before Twitch sent anyone                 |                |          |        |
      | Willow          | Twitch didn't say whether it went                   |                |          |        |
    When I press "Favourite" on "BlockByBlockBea"
    And I choose "Favourites"
    Then "BlockByBlockBea" is in the list
    When I press "Favourite" on "BlockByBlockBea"
    Then I am told "BlockByBlockBea is no longer a favourite"
    And the page says "No favourites yet"

  @screen @63/keyboard-narrow-light
  Scenario Outline: The drawer works by keyboard in a small window
    Given the dashboard is 900 by 640
    And "Text size" is set to "125%"
    And "Theme" is set to "<look>"
    When I press "Raid"
    Then the keyboard reaches everything on the page
    And nothing is cut off
    When I press the key "Esc"
    Then "The raid drawer" closes
    And the keyboard is on "Raid"

    Examples:
      | look  |
      | Light |
      | Dark  |
