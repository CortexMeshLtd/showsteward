Feature: Things Twitch has to allow first

  Background:
    Given I am signed in to Twitch
    And Twitch has not let ShowSteward "AutoMod's held messages"
    And Twitch has not let ShowSteward "Shield mode"

  @screen @6b/automod-permission-asked @6c/shield-permission-asked
  Scenario: The Chat panel and the Twitch page say what I have not allowed yet
    When I open the dashboard
    Then the Chat panel says:
      | words                                 |
      | See AutoMod's held messages here      |
      | Turn shield mode on and off from here |
    And I can press "Allow it on Twitch"
    When I open the Twitch page
    Then the list "Permissions" has:
      | permission              | allowed       |
      | AutoMod's held messages | Not asked yet |
      | Shield mode             | Not asked yet |

  @screen @chat/strip-goes-once-allowed
  Scenario: Once allowed, it stops asking and works
    When I let ShowSteward "AutoMod's held messages" on Twitch
    And AutoMod holds "that boss is evil" from Kettle_Kat
    Then the Chat panel doesn't say "See AutoMod's held messages here"
    And my chat ends with:
      | who        | says              | marked                                      |
      | Kettle_Kat | that boss is evil | dimmed on amber: Held by AutoMod · Bullying |
    When I let ShowSteward "Shield mode" on Twitch
    And I press "Shield"
    Then the Chat panel doesn't say "Turn shield mode on and off from here"
    And in my chat, "Shield mode" is on
