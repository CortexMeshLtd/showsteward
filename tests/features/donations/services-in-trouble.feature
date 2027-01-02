Feature: When a donation service is in trouble

  @screen @44/relay-not-reached @79/internet-off @81/trying-again
  Scenario Outline: A service that can't be reached says so on its page, until Try now finds it again
    Given <service> is connected
    And <away> can't be reached
    And 1 minute passes
    When I open the <service> page
    Then the page says:
      | words     |
      | <status>  |
      | <words>   |
    When <away> answers again
    And I press "Try now"
    Then the page says "Connected"

    Examples:
      | service        | away           | status                  | words                                                                                                            |
      | Ko-fi          | the relay      | Trying again            | The relay can't be reached                                                                                       |
      | Throne         | the relay      | Trying again            | Gifts the relay already has will arrive when it reconnects. One bought while the relay itself can't be reached may be lost: check Throne. |
      | Buy Me a Coffee | the relay     | Trying again            | While the relay itself can't be reached, Buy Me a Coffee tries a payment again for about two and a half hours. One it gave up on may be lost: check Buy Me a Coffee. After many failures in a row it switches the webhook off and emails you: switch it on again on the webhook's page there. |
      | Tiltify        | Tiltify        | Trying again            | ShowSteward can't reach Tiltify just now. It keeps trying, and donations made meanwhile are not lost.           |
      | StreamElements | StreamElements | Trying again            | ShowSteward can't reach StreamElements just now.                                                                 |
      | Streamlabs     | Streamlabs     | Trying Streamlabs again | Trying again                                                                                                     |

  @screen @44/link-no-longer-accepted @44/another-copy-collects @44/tiltify-signing-in-again @79/token-refused-later @80/fourthwall-disconnects @81/sign-in-again
  Scenario Outline: A service that needs me says what happened, and has the button that puts it right
    Given <service> is connected
    And <trouble>
    When I open the Integrations page
    Then "<service>" says "Needs you"
    When I open the <service> page
    Then the page says:
      | words     |
      | Needs you |
      | <title>   |
      | <words>   |
    And I can press "<button>" on "<title>"

    Examples:
      | service        | trouble                                                    | title                                    | words                                                                                                                                     | button          |
      | Ko-fi          | the relay no longer accepts my Ko-fi link                  | Make a new Ko-fi link                    | The relay no longer accepts your Ko-fi link. Make a new link and paste it into Ko-fi.                                                      | Make a new link |
      | Ko-fi          | a second copy of ShowSteward opened with my Ko-fi link     | Connect Ko-fi again                      | Another copy of ShowSteward is collecting your Ko-fi donations now. To have them here, close it, then choose Connect again.                | Connect again   |
      | Tiltify        | Tiltify ended ShowSteward's sign-in                        | Sign in to Tiltify again                 | Your campaign and settings here are kept.                                                                                                  | Sign in again   |
      | StreamElements | StreamElements ended ShowSteward's sign-in                 | Paste your StreamElements JWT again      | StreamElements no longer accepts your JWT, so tips don't play here.                                                                        | Paste it again  |
      | Twitch charity | Twitch no longer lets ShowSteward "Twitch charity" | Allow it on Twitch again | Twitch no longer lets ShowSteward read your charity campaign. | Allow it on Twitch |
      | Streamlabs     | Streamlabs ended ShowSteward's sign-in                     | Streamlabs ended ShowSteward's sign-in   | Your settings here are kept.                                                                                                               | Sign in again   |
      | Fourthwall     | Fourthwall ended ShowSteward's sign-in                     | Sign in to Fourthwall again              | Fourthwall says ShowSteward was disconnected from your account there, so nothing more arrives. Sign in again to carry on.                   | Sign in again   |

  @core @42/tiltify-campaign-ended
  Scenario Outline: When a service stops, I am told why and what to do
    Given <service> is connected
    When <what happens>
    Then I am told:
      | words   |
      | <words> |

    Examples:
      | service        | what happens                                           | words                                                                                                                                       |
      | Ko-fi          | the relay needs a newer ShowSteward                    | ShowSteward needs an update before it can collect Ko-fi donations again. The relay keeps them for up to 72 hours.                          |
      | Tiltify        | "Cats in hats" ends on Tiltify                         | "Cats in hats" has ended on Tiltify, so no more donations come from it. Choose another campaign when you start one.                         |
      | Tiltify        | "Cats in hats" is removed from Tiltify                 | ShowSteward can't find "Cats in hats" on Tiltify any more. Choose another campaign.                                                        |
      | DonorDrive     | DonorDrive can't be reached                            | ShowSteward can't reach www.extra-life.org just now. It keeps trying, and donations made meanwhile are not lost.                           |
      | DonorDrive     | "Cats in hats" is removed from DonorDrive              | Your fundraising page is no longer on www.extra-life.org. Paste the address of your new page to follow that one.                           |
      | Twitch charity | Twitch no longer lets ShowSteward "Twitch charity"     | Twitch no longer lets ShowSteward read your charity campaign. Allow it again to carry on.                                                  |
      | Twitch charity | Twitch ends ShowSteward's sign-in                      | Sign in to Twitch again. Charity donations don't come in until you do.                                                                     |
      | Patreon        | Patreon ends ShowSteward's sign-in                     | Patreon ended ShowSteward's sign-in. Sign in again so ShowSteward can look after its connection. What already arrives still does.          |

  @core @donations/asked-to-wait
  Scenario Outline: A service that asks ShowSteward to wait is left alone until then
    Given <service> is connected
    When <service> asks ShowSteward to wait 2 minutes
    And 119 seconds pass
    Then I am told "<words>"
    And nothing is sent to <service>

    Examples:
      | service        | words                                                                                                    |
      | Tiltify        | Tiltify asked ShowSteward to wait before asking again. It carries on by itself.                         |
      | DonorDrive     | www.extra-life.org asked ShowSteward to wait before asking again. It carries on by itself.              |
      | StreamElements | StreamElements asked ShowSteward to wait before connecting again. It carries on by itself.              |

  @core @donations/back-by-itself
  Scenario Outline: A service that can be reached again carries on by itself
    Given <service> is connected
    And <away> can't be reached
    When Kettle_Kat pays £5.00 on <service> for "<what>"
    And <away> answers again
    And 1 minute passes
    Then <service> is connected
    And <service> has <number> recent events
    And <alerts> plays

    Examples:
      | service        | away           | what             | number | alerts   |
      | Ko-fi          | the relay      | a donation       | 1      | 1 alert  |
      | Patreon        | the relay      | a new membership | 1      | 1 alert  |
      | StreamElements | StreamElements | a donation       | 0      | no alert |
      | Streamlabs     | Streamlabs     | a donation       | 0      | no alert |

  @core @donations/delayed-within-a-minute
  Scenario Outline: ShowSteward knows within a minute that the relay is gone
    Given Ko-fi is connected
    When <what happens>
    And the relay can't be reached
    And 60 seconds pass
    Then Ko-fi is connecting again

    Examples:
      | what happens                    |
      | the relay closes the connection |
      | the relay goes silent           |

  @core @donations/streamelements-gone-quiet
  Scenario: A line to StreamElements that goes dead is opened again by itself
    Given StreamElements is connected
    When StreamElements goes silent
    And 80 seconds pass
    And Kettle_Kat donates £5.00 on StreamElements
    Then Kettle_Kat's donation alert plays with "£5.00"
