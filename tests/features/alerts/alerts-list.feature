Feature: The Alerts page

  @screen @4/alerts-grouped-list @4/donation-services-named @4/four-headings-narrow @43/kofi-rows-after-donation
  Scenario: Every alert there is, in a new copy
    Given I have just installed ShowSteward
    And the Studio is as small as it goes
    When I open the Alerts page
    Then the list has:
      | Heading   | Alert               | Switch |
      | Twitch    | Follow              | on     |
      | Twitch    | Subscription        | on     |
      | Twitch    | Resub               | on     |
      | Twitch    | Gift subs           | on     |
      | Twitch    | Cheer               | on     |
      | Twitch    | Raid                | on     |
      | Twitch    | Channel reward      | on     |
      | Twitch    | Hype Train          | off    |
      | Twitch    | Watch streak        | on     |
      | Twitch    | Sub upgrade         | on     |
      | Twitch    | Pay it forward      | off    |
      | Twitch    | Bits badge          | off    |
      | Twitch    | Mod anniversary     | on     |
      | Twitch    | Twitch's own reward | on     |
      | Twitch    | Power-up            | on     |
      | Donations | Donation            | on     |
      | Donations | Membership          | on     |
      | Donations | Shop order          | on     |
      | Donations | Commission          | on     |
      | Donations | Gift to chat        | on     |
      | Donations | Wishlist gift       | on     |
      | Big wins  | Slots jackpot       | on     |
      | Big wins  | Big heist           | on     |
      | Catch-up  | Catch-up            | on     |
    And I can press these on every line of the list:
      | button |
      | Switch |
      | Test   |
      | Edit   |
    And nothing is cut off
    And these say:
      | what          | says                                                                                  |
      | Donation      | Ko-fi, Tiltify, DonorDrive, Twitch charity, StreamElements, Streamlabs, Fourthwall and Buy Me a Coffee |
      | Membership    | Someone starts a membership on Ko-fi, Patreon, Fourthwall or Buy Me a Coffee                           |
      | Shop order    | Someone buys from your Ko-fi, Fourthwall or Buy Me a Coffee shop                                       |
      | Commission    | Someone commissions you on Ko-fi or Buy Me a Coffee                                                      |
      | Wishlist gift | Someone buys you a gift on Throne, or pays towards one on Buy Me a Coffee                                                     |
    And "Donation" has no warning
    And the page doesn't say "animation"

  @screen @alerts/what-a-row-tells
  Scenario: What each alert's row tells me
    Given the cheer alert has the sizes "1,000 or more, 100 to 999, 1 to 99"
    And the game "Slots" is off
    And the follow alert was changed in the rule editor
    When I open the Alerts page
    Then these say:
      | what           | says                                                     |
      | Cheer          | 3 sizes, by amount                                       |
      | Channel reward | Set per reward                                           |
      | Slots jackpot  | Slots is off                                             |
      | Follow         | Changed in the rule editor: open it to see what it does. |

  @screen @4/how-they-look
  Scenario: The alerts look as my theme has them
    Given the theme "Marquee" is on stream
    And I am on the Alerts page
    When I press "How they look in Marquee"
    Then the Themes page opens
    And "Marquee" is chosen
    And "Alerts" is chosen
    When I put the theme "Neon" on stream
    And I open the Alerts page
    Then I can press "How they look in Neon"

  @screen @real-overlay @alerts/pictures-in-my-theme
  Scenario: The picture beside each alert is in my theme
    Given the theme "Neon" is on stream
    When I open the Alerts page
    Then every alert looks as in "Neon"

  @screen @real-overlay @alerts/pictures-in-my-own-card
  Scenario: The picture beside each alert has the card my viewers get, whatever it plays
    Given I have the animation "Curtain call", with:
      | what    | is               |
      | Copy of | Marquee · Follow |
    And I have the theme "Box office", with:
      | what                     | is                |
      | Alert card's fill colour | #f3e6cc           |
      | Alert card's opacity     | 100%              |
      | Alert card's border      | 6 px, #b3122b     |
      | Follow's animation       | Marquee · Big win |
      | Raid's animation         | Curtain call      |
    And in the theme "Box office", "Alert card" is drawn with "a card in the theme's own colours"
    And the theme "Box office" is on stream
    And ShowSteward restarts
    When I open the Alerts page
    Then my card is "#f3e6cc" with "#b3122b" edges in:
      | where                   |
      | Follow's picture        |
      | Raid's picture          |
      | Cheer's picture         |
      | Wishlist gift's picture |
    When Kettle_Kat follows me
    Then my card is "#f3e6cc" with "#b3122b" edges in:
      | where     |
      | my stream |

  @screen @real-overlay @alerts/pictures-without-a-wait
  Scenario: The next pictures come as soon as the ones before them are there
    Given the Studio is on a portrait monitor
    And I have the theme "Box office", with:
      | what                     | is      |
      | Alert card's fill colour | #f3e6cc |
      | Alert card's opacity     | 100%    |
    And in the theme "Box office", "Alert card" is drawn with "a card in the theme's own colours"
    And the theme "Box office" is on stream
    When I open the Alerts page
    And 2 seconds pass
    Then each picture I can see has my "#f3e6cc" card

  @screen @alerts/list-could-not-load
  Scenario: The alerts can't be loaded
    Given ShowSteward doesn't answer the page
    When I open the Alerts page
    And 10 seconds pass
    Then the page says "Your alerts could not be loaded"
    And I can press "Try again"
