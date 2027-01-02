Feature: Channels I moderate for

  @core @83/rail-shield-appears @modview/told-of-a-new-channel @modview/works-with-my-own-off @modview/only-channels-twitch-says-i-mod @modview/channels-gone-after-signing-out
  Scenario: Other channels give me their mod view: two I mod for, and NewHere's, where Twitch doesn't say I mod
    Given I am a moderator for OtherStreamer on Twitch
    And I am a moderator for Rookwood on Twitch
    And "Mod view" is off
    When OtherStreamer gives me the mod view, as "Trusted"
    And NewHere gives me the mod view, as "Trusted"
    And 1 hour passes
    Then the channels I mod for are:
      | channel       |
      | OtherStreamer |
    And Activity says "OtherStreamer gave you the mod view"
    And Activity doesn't say "NewHere"
    When Rookwood gives me the mod view, as "Helper"
    And ShowSteward restarts
    Then the channels I mod for are:
      | channel       |
      | OtherStreamer |
      | Rookwood      |
    When I open the mod view of OtherStreamer
    Then the mod view of OtherStreamer is open
    When I sign out of Twitch
    Then the channels I mod for are:
      | channel |

  @screen @modview/the-shield-in-the-rail @83/channels-you-mod-for
  Scenario: The shield in the dashboard's main rail, and the list behind it
    Given the dashboard is open
    Then the page has no "Channels you mod for"
    When OtherStreamer gives me the mod view, as "Trusted"
    Then the shield "Channels you mod for" has no dot
    When OtherStreamer goes live
    Then the shield "Channels you mod for" has a dot
    When I press "Channels you mod for"
    Then "@otherstreamer" says "Trusted"
    And I can press "Open" on "@otherstreamer"
    When OtherStreamer closes their ShowSteward
    Then I can press "Prepare" on "@otherstreamer"

  @screen @modview/ask-twitch-which-channels
  Scenario: ShowSteward hasn't asked Twitch yet
    Given OtherStreamer gave me the mod view, as "Trusted"
    And Twitch has not let ShowSteward "read the channels I mod for"
    When I press "Channels you mod for"
    Then I am asked "See the channels you mod for?"
    And I can press "Ask Twitch"
    And the page doesn't say "OtherStreamer"

  @screen @modview/open-another-channels-mod-view
  Scenario: Opening their mod view
    Given OtherStreamer gave me the mod view, as "Trusted"
    And the dashboard is open
    When I press "Channels you mod for"
    And I press "Open" on "@otherstreamer"
    Then the mod view of OtherStreamer is open
    And the page says "OtherStreamer's channel"
    And the dashboard says "Modding OtherStreamer"

  @screen @modview/modding-two-channels @modview/whose-channel-this-window-is @modview/their-mod-view-taken-from-me
  Scenario: Two channels at once while I am live, until one takes it away
    Given I am live
    And OtherStreamer gave me the mod view, as "Trusted"
    And Rookwood gave me the mod view, as "Trusted"
    When I open the mod view of OtherStreamer
    Then the page says:
      | words                                                                                    |
      | OtherStreamer's channel                                                                  |
      | You're Trusted here. You're live yourself: your own stream carries on in your dashboard. |
      | My dashboard                                                                             |
    When I open the mod view of Rookwood
    And I press "My dashboard"
    And I press "Modding 2 channels"
    Then I can press "OtherStreamer"
    And I can press "Rookwood"
    And I can press "Close all"
    When OtherStreamer takes the mod view away from me
    Then the mod view of OtherStreamer is closed
    And I am told "OtherStreamer took your mod view away"
    And I am told "Their window has closed. Your own stream isn't affected."

  @by-hand @to-build @modview/really-modding-while-live
  Scenario: Moderating a friend's stream during my own
    Given I am live, and a friend who gave me their mod view is live too
    When I open their mod view and time somebody out there
    Then it happens in the friend's chat and not in mine
    And my own stream carries on
