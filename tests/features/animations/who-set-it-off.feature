Feature: A tag says who set an animation off

  Background:
    Given the theme "Marquee" is on stream
    And "!hype" plays the animation "Hype burst"
    And "Hydrate!" plays the animation "Hype burst"

  @core @7a/name-tag-while-playing
  Scenario: The tag has the name of whoever used the command or the reward
    Given "Follow" plays the animation "Hype burst"
    When Kettle_Kat says "!hype" in chat
    Then the animation "Hype burst" plays with:
      | what     | is                |
      | Name tag | Kettle_Kat, !hype |
    When Rookwood redeems "Hydrate!"
    Then the animation "Hype burst" plays with:
      | what     | is                 |
      | Name tag | Rookwood, Hydrate! |
    When I test the command "!hype"
    Then the animation "Hype burst" plays with:
      | what     | is                  |
      | Name tag | SampleViewer, !hype |
    And nothing is sent to Twitch
    When Kettle_Kat follows me
    Then the animation "Hype burst" plays with:
      | what     | is   |
      | Name tag | none |

  @core @real-overlay @animations/what-the-tag-says
  Scenario: The tag says what they did, for as long as it plays
    Given the theme "Cosy" is on stream
    When Kettle_Kat says "!hype" in chat
    Then viewers see "Kettle_Kat used !hype"
    And on stream, "Name tag" has the look of the theme "Cosy"
    And on stream, "Name tag" is small and at the bottom left
    When the animation "Hype burst" finishes
    Then viewers don't see "Kettle_Kat used !hype"
    When Rookwood redeems "Hydrate!"
    Then viewers see "Rookwood redeemed Hydrate!"
    When the animation "Hype burst" finishes
    Then viewers don't see "Rookwood redeemed Hydrate!"
