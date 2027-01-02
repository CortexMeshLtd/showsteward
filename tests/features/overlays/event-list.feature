Feature: The event list on stream

  @screen @9g/event-list-page
  Scenario: What an event list starts with, and a sample event
    Given I have the widget "Event list"
    When I open the settings of the widget "Event list"
    Then my settings are:
      | setting           | is            |
      | Title             | Recent        |
      | Events shown      | 5             |
      | Newest            | At the top    |
      | Show amounts      | on            |
      | After a restart   | Keep the list |
      | Follows           | on            |
      | Subs and upgrades | on            |
      | Gift subs         | on            |
      | Cheers            | on            |
      | Raids             | on            |
      | Donations         | on            |
    When I press "Look closer"
    And I press "Add a sample event"
    Then the preview shows "Rookwood"
    And I am told "A sample sub added to the top of the preview"
    And ShowSteward isn't asked to do anything

  @screen @overlays/event-list-with-less
  Scenario: Less in each row of the event list, and no kind of event at all
    Given I have the settings of the widget "Event list" open
    Then the preview shows "Recent"
    And the preview shows "500 bits"
    When I type "" in "Title"
    And I turn off "Show amounts"
    Then the preview shows "mossy_owl"
    And the preview doesn't show "500 bits"
    And the preview doesn't show "Recent"
    When I turn off "Follows"
    And I turn off "Subs and upgrades"
    And I turn off "Gift subs"
    And I turn off "Cheers"
    And I turn off "Raids"
    And I turn off "Donations"
    Then the page says "Switch on at least one kind to show anything."

  # Twitch also says that each of the 5 people got a sub, and none of them has a row.
  @core @9g/events-reach-obs
  Scenario: What the event list says about what happens on Twitch
    Given I am live
    And I have the widget "Event list", with:
      | what         | is |
      | Events shown | 10 |
    And all my alerts are off
    When Kettle_Kat follows me
    And SubSam subscribes at tier 1
    And VipVera subscribes at tier 2
    And Rookwood subscribes at tier 3
    And ModMina resubscribes for month 7 with "Still here"
    And Kettle_Kat gifts 1 sub
    And Kettle_Kat gifts 5 subs
    And somebody gifts 5 subs
    And Kettle_Kat cheers 500 bits
    And OtherStreamer raids me with 12 viewers
    And 2 seconds pass
    Then on stream, "Event list" has:
      | who           | what        |
      | OtherStreamer | 12 raiders  |
      | Kettle_Kat    | 500 bits    |
      | Anonymous     | 5 gift subs |
      | Kettle_Kat    | 5 gift subs |
      | Kettle_Kat    | 1 gift sub  |
      | ModMina       | 7 months    |
      | Rookwood      | Tier 3 sub  |
      | VipVera       | Tier 2 sub  |
      | SubSam        | new sub     |
      | Kettle_Kat    | followed    |

  @core @overlays/donations-reach-event-list
  Scenario: What the event list says about donations, members and my shop
    Given I am live
    And I have the widget "Event list", with:
      | what         | is |
      | Events shown | 10 |
    And all my alerts are off
    And SubSam asked Ko-fi to keep them private
    When Kettle_Kat donates £5.00 on Ko-fi
    And SubSam donates £5.00 on Ko-fi
    And Kettle_Kat becomes a member
    And Kettle_Kat's membership renews
    And Kettle_Kat orders £12.00 from my shop
    And Kettle_Kat asks for a commission
    And Kettle_Kat pays £20.00 on Fourthwall for "1 gift to chat"
    And Kettle_Kat pays £100.00 on Fourthwall for "5 gifts to chat"
    And 2 seconds pass
    Then on stream, "Event list" has:
      | who        | what            |
      | Kettle_Kat | 5 gifts to chat |
      | Kettle_Kat | 1 gift to chat  |
      | Kettle_Kat | commission      |
      | Kettle_Kat | £12.00 order    |
      | Kettle_Kat | renewed         |
      | Kettle_Kat | new member      |
      | Someone    | £5.00           |
      | Kettle_Kat | £5.00           |

  @core @overlays/waiting-alert-joins-list-later
  Scenario: An event joins the list as its alert plays, skipped or not, and also when its alert is off
    Given I am live
    And I have the widget "Event list"
    And the follow alert is off
    And SubSam's sub alert is playing
    When Kettle_Kat cheers 500 bits
    Then on stream, "Event list" has:
      | who    | what    |
      | SubSam | new sub |
    When SubSam's sub alert finishes
    And 2 seconds pass
    Then Kettle_Kat's cheer alert plays
    And on stream, "Event list" has:
      | who        | what     |
      | Kettle_Kat | 500 bits |
      | SubSam     | new sub  |
    When I skip Kettle_Kat's cheer alert
    And Rookwood follows me
    And 2 seconds pass
    Then on stream, "Event list" has:
      | who        | what     |
      | Rookwood   | followed |
      | Kettle_Kat | 500 bits |
      | SubSam     | new sub  |

  @core @overlays/which-events-join-list
  Scenario: Alerts I dismiss or clear stay off the list, and those I catch up on join it
    Given I am live
    And I have the widget "Event list"
    And SubSam's sub alert is playing
    And Kettle_Kat's cheer alert is waiting
    When I skip Kettle_Kat's cheer alert
    And SubSam's sub alert finishes
    Then on stream, "Event list" has:
      | who    | what    |
      | SubSam | new sub |
    When I hold alerts
    And Rookwood follows me
    And I clear the alerts that are waiting
    Then no alert plays
    And on stream, "Event list" has:
      | who    | what    |
      | SubSam | new sub |
    When Kettle_Kat cheers 500 bits
    And I press "Catch up in one"
    Then on stream, "Event list" has:
      | who        | what     |
      | Kettle_Kat | 500 bits |
      | SubSam     | new sub  |

  @core @overlays/tests-stay-off-event-list
  Scenario: A test alert never joins the event list or takes the top
    Given I am live
    And I have the widget "Event list"
    And I have the widget "Top of the stream"
    And Ko-fi is connected
    And Kettle_Kat cheered 50 bits
    When I send a test cheer
    Then the test cheer plays
    When I send a test of £50.00 from Ko-fi
    Then the test donation plays
    When all the alerts have played
    Then on stream, "Event list" has:
      | who        | what    |
      | Kettle_Kat | 50 bits |
    And on stream, "Top cheerer" says "Kettle_Kat"
    And on stream, "Top cheerer" says "50 bits"
    And viewers don't see "£50.00"

  @core @9g/event-list-choices
  Scenario: What I choose changes the list on stream
    Given I am live
    And I have the widget "Event list"
    And all my alerts are off
    And Kettle_Kat followed me
    And Rookwood cheered 100 bits
    And OtherStreamer raided me with 12 viewers
    And NewHere followed me
    When I change the widget "Event list" to have:
      | what         | is |
      | Events shown | 3  |
    Then on stream, "Event list" has:
      | who           | what       |
      | NewHere       | followed   |
      | OtherStreamer | 12 raiders |
      | Rookwood      | 100 bits   |
    When I change the widget "Event list" to have:
      | what         | is  |
      | Events shown | 5   |
      | Follows      | off |
    Then on stream, "Event list" has:
      | who           | what       |
      | OtherStreamer | 12 raiders |
      | Rookwood      | 100 bits   |
    When I change the widget "Event list" to have:
      | what    | is  |
      | Follows | on  |
      | Cheers  | off |
      | Raids   | off |
    Then on stream, "Event list" has:
      | who        | what     |
      | NewHere    | followed |
      | Kettle_Kat | followed |

  @screen @overlays/new-event-is-lit
  Scenario: A new event is lit for a moment and pushes the oldest out, with the newest at the top or the bottom
    Given I have the widget "Event list", with:
      | what         | is |
      | Events shown | 3  |
    And all my alerts are off
    And SubSam subscribed at tier 1
    And Rookwood cheered 100 bits
    And OtherStreamer raided me with 12 viewers
    When Kettle_Kat follows me
    Then on stream, "Event list" has:
      | who           | what       |
      | Kettle_Kat    | followed   |
      | OtherStreamer | 12 raiders |
      | Rookwood      | 100 bits   |
    And on stream, "Kettle_Kat" is lit
    When 3 seconds pass
    Then on stream, "Kettle_Kat" isn't lit
    When I change the widget "Event list" to have:
      | what   | is            |
      | Newest | At the bottom |
    Then on stream, "Event list" has:
      | who           | what       |
      | Rookwood      | 100 bits   |
      | OtherStreamer | 12 raiders |
      | Kettle_Kat    | followed   |

  @core @overlays/banned-viewer-leaves-list
  Scenario: A viewer who is timed out stays on the list, and one who is banned leaves it
    Given I am live
    And I have the widget "Event list"
    And all my alerts are off
    And Rookwood followed me
    And Kettle_Kat followed me
    When ModMina times out Rookwood for 10 minutes
    Then on stream, "Event list" has:
      | who        | what     |
      | Kettle_Kat | followed |
      | Rookwood   | followed |
    When ModMina bans Rookwood
    Then on stream, "Event list" has:
      | who        | what     |
      | Kettle_Kat | followed |

  @core @overlays/event-list-after-restart @9g/going-live-starts-empty
  Scenario Outline: The event list and the tops last as long as the stream does
    Given I have the widget "Event list", with:
      | what            | is                |
      | After a restart | <after a restart> |
    And I have the widget "Top of the stream", with:
      | what          | is         |
      | Before anyone | Nobody yet |
    And I am live
    And Kettle_Kat cheered 500 bits
    When ShowSteward restarts
    Then on stream, "Event list" has <kept>
    And on stream, "Top cheerer" says "Kettle_Kat"
    When my stream drops
    And my stream comes back within 10 minutes
    Then on stream, "Event list" has <kept>
    And on stream, "Top cheerer" says "Kettle_Kat"
    When my stream ends
    And 1 day passes
    And my stream starts
    Then on stream, "Event list" has <next stream>
    And on stream, "Top cheerer" says "Nobody yet"

    Examples:
      | after a restart | kept    | next stream |
      | Keep the list   | 1 event | 1 event     |
      | Start empty     | 1 event | 0 events    |
